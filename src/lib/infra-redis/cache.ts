import "server-only";

import { serverConfig, serviceNameOf } from "@/lib/core-config/server";
import { isPendingCopy, readReplyRecord } from "@/lib/data-parsers";
import {
  AUDIT_COLUMN,
  type CoreReply,
  type CoreRequest,
  DEFAULT_SERVICE,
  requestRecordId,
} from "@/lib/data-schemas";
import { CbsControlTable, CbsRecordFunction, CbsRequestType, isCbsMutationRequest } from "@/types";
import {
  cacheDelete,
  cacheGet,
  cacheKey,
  cacheSet,
  deleteKeysMatching,
  SPEC_CACHE_PATTERNS,
} from "./client";

/* -------------------------------------------------------------------------- */
/* Declarative Domain Specification Policies                                  */
/* -------------------------------------------------------------------------- */

interface SpecCachePolicy {
  resolveKey: (id: string) => string;
  ttlSeconds: number;
}

const { cacheKeys, specTtlSeconds, menuTtlSeconds } = serverConfig.redis;

/** The cached config tables: a read of one record is cached, a write to one clears it. */
const SPEC_POLICIES: ReadonlyMap<string, SpecCachePolicy> = new Map([
  [CbsControlTable.FORM_CONFIG, { resolveKey: cacheKeys.formSpec, ttlSeconds: specTtlSeconds }],
  [
    CbsControlTable.MODEL_DEFINITION,
    { resolveKey: cacheKeys.modelSpec, ttlSeconds: specTtlSeconds },
  ],
  [
    CbsControlTable.INQUIRY_CONFIG,
    { resolveKey: cacheKeys.inquirySpec, ttlSeconds: specTtlSeconds },
  ],
  [CbsControlTable.MENU_TREE, { resolveKey: cacheKeys.menu, ttlSeconds: menuTtlSeconds }],
  [CbsControlTable.MENU, { resolveKey: cacheKeys.menu, ttlSeconds: menuTtlSeconds }],
]);

/* -------------------------------------------------------------------------- */
/* Cache Key & Specification Descriptor Resolution                            */
/* -------------------------------------------------------------------------- */

/**
 * The cache key and TTL for a read of one spec record from the core (`GET` + `S` on a table in
 * `SPEC_POLICIES`, with a record ID), else `null`: writes, lists (`L`), new IDs (`ID`) and inquiry
 * searches (`Q`) are runtime data, and the key carries no record function. The control name and
 * record ID are already trimmed and upper-cased by the wire schema.
 */
export function resolveCacheDescriptor(target: CoreRequest): { key: string; ttl: number } | null {
  const { context } = target;
  // Spec keys carry no service, and spec tables live on the core: cache only the core's reads
  if (serviceNameOf(context.servicePath) !== DEFAULT_SERVICE) return null;
  if (context.requestType !== CbsRequestType.GET) return null;
  if (context.recordFunction !== CbsRecordFunction.SEE) return null;

  const policy = SPEC_POLICIES.get(context.controlName);
  const recordId = requestRecordId(target);
  if (!policy || !recordId) return null;
  return { key: policy.resolveKey(recordId), ttl: policy.ttlSeconds };
}

/**
 * After a successful write (`PUT`, `DEL`, `REV`) to a cached table, clears that record's specs.
 * Spec keys are the record ID, which can differ from the table a model's data names (model
 * `USER.MGT` has TABLENAME `USER_MGT`), so both are cleared.
 */
export async function autoInvalidateOnMutation(target: CoreRequest): Promise<number> {
  const { controlName, requestType } = target.context;
  if (!SPEC_POLICIES.has(controlName)) return 0;
  if (!isCbsMutationRequest(requestType)) return 0;

  // A save carries the whole record (`data.record`); authorize, delete and reverse only its ID
  const record = target.data.record as Record<string, unknown> | undefined;
  const tableName =
    typeof record?.TABLENAME === "string" ? record.TABLENAME.trim().toUpperCase() : "";
  const targetIds = new Set([requestRecordId(target), tableName].filter(Boolean));

  if (targetIds.size > 0) {
    const counts = await Promise.all([...targetIds].map((id) => invalidateCache(id)));
    return counts.reduce((sum, n) => sum + n, 0);
  }

  if (controlName === CbsControlTable.MENU_TREE || controlName === CbsControlTable.MENU) {
    return cacheDelete(cacheKey(cacheKeys.menu("*")));
  }

  return 0;
}

/* -------------------------------------------------------------------------- */
/* Concurrency & Read-Through API                                             */
/* -------------------------------------------------------------------------- */

/**
 * A reply the spec cache may keep: a done reply (`isReplyDone`) that carries a record, and not an
 * unauthorized copy (`isPendingCopy`: `INAU`, `VERF`, `IHLD`, `HNAU`, or an audit it can't read),
 * so one designer's unapproved change is never served to every operator. A record with no column
 * but `auditData` is no spec either: kept, it would hide the real one until the TTL ends. The cache
 * belongs to the app, so this rule holds whatever copy the core returns.
 */
export function isCacheableReply(reply: CoreReply): boolean {
  const record = readReplyRecord(reply);
  if (!record || isPendingCopy(record)) return false;
  return Object.keys(record.record).some((column) => column !== AUDIT_COLUMN);
}

const inflight = new Map<string, Promise<unknown>>();

/**
 * Collapses concurrent requests for the same key into a single underlying fetch execution.
 */
function singleFlight<T>(key: string, run: () => Promise<T>): Promise<T> {
  const pending = inflight.get(key) as Promise<T> | undefined;
  if (pending) return pending;

  const promise = run().finally(() => inflight.delete(key));
  inflight.set(key, promise);
  return promise;
}

/**
 * Gets a cached item by key or executes the fetcher function on miss / circuit trip.
 * Concurrent misses share one fetch and all receive its result; only results that pass
 * `shouldCache` are stored, so failures are returned but never cached.
 */
export async function getOrSet<T>(
  key: string,
  fetcher: () => Promise<T>,
  ttlSeconds: number,
  shouldCache: (value: T) => boolean,
): Promise<T> {
  const fullKey = cacheKey(key);
  // `cacheGet` and `cacheSet` skip Redis themselves while it is disabled or the circuit is open
  const cached = await cacheGet<T>(fullKey);
  if (cached !== null) return cached;

  return singleFlight(fullKey, async () => {
    const freshData = await fetcher();
    if (shouldCache(freshData)) await cacheSet(fullKey, freshData, ttlSeconds);
    return freshData;
  });
}

/**
 * Invalidation hook to clear all or specific model/form/inquiry/menu schema caches.
 */
export async function invalidateCache(controlName?: string): Promise<number> {
  if (controlName) {
    const cleanCmd = controlName.trim().toUpperCase();
    const patterns = [
      cacheKey(cacheKeys.formSpec(`${cleanCmd}*`)),
      cacheKey(cacheKeys.modelSpec(`${cleanCmd}*`)),
      cacheKey(cacheKeys.inquirySpec(`${cleanCmd}*`)),
      cacheKey(cacheKeys.menu(`${cleanCmd}*`)),
    ];
    return deleteKeysMatching(patterns);
  }

  // "All" means every spec and menu key, never sessions or rate-limit counters.
  return deleteKeysMatching(SPEC_CACHE_PATTERNS);
}
