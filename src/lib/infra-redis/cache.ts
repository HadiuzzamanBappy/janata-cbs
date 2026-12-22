import "server-only";

import { serverConfig, serviceNameOf } from "@/lib/core-config/server";
import { isPendingCopy, readCoreRecord } from "@/lib/data-parsers";
import {
  type CoreEnvelope,
  type CoreReply,
  DEFAULT_SERVICE,
  isReplyDone,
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
 * searches (`Q`) are runtime data, and the key carries no record function. The envelope's fields
 * are already trimmed and upper-cased by the wire schema.
 */
export function resolveCacheDescriptor(
  target: Pick<
    CoreEnvelope,
    "servicePath" | "requestType" | "recordFunction" | "controlName" | "recordId"
  >,
): { key: string; ttl: number } | null {
  // Spec keys carry no service, and spec tables live on the core: cache only the core's reads
  if (serviceNameOf(target.servicePath) !== DEFAULT_SERVICE) return null;
  if (target.requestType !== CbsRequestType.GET) return null;
  if (target.recordFunction !== CbsRecordFunction.SEE) return null;

  const policy = SPEC_POLICIES.get(target.controlName);
  if (!policy || !target.recordId) return null;
  return { key: policy.resolveKey(target.recordId), ttl: policy.ttlSeconds };
}

/**
 * After a successful write (`PUT`, `DEL`, `REV`) to a cached table, clears that record's specs.
 * Spec keys are the record ID, which can differ from the table a model's data names (model
 * `USER.MGT` has TABLENAME `USER_MGT`), so both are cleared.
 */
export async function autoInvalidateOnMutation(
  target: Pick<CoreEnvelope, "requestType" | "controlName" | "recordId" | "data">,
): Promise<number> {
  if (!SPEC_POLICIES.has(target.controlName)) return 0;
  if (!isCbsMutationRequest(target.requestType)) return 0;

  const { TABLENAME } = target.data;
  const tableName = typeof TABLENAME === "string" ? TABLENAME.trim().toUpperCase() : "";
  const targetIds = new Set([target.recordId, tableName].filter(Boolean));

  if (targetIds.size > 0) {
    const counts = await Promise.all([...targetIds].map((id) => invalidateCache(id)));
    return counts.reduce((sum, n) => sum + n, 0);
  }

  if (
    target.controlName === CbsControlTable.MENU_TREE ||
    target.controlName === CbsControlTable.MENU
  ) {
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
 * so one designer's unapproved change is never served to every operator. The cache belongs to the app, so this rule holds whatever copy the
 * core returns.
 */
export function isCacheableReply(reply: CoreReply): boolean {
  if (!isReplyDone(reply)) return false;
  const record = readCoreRecord(reply.data);
  return record !== undefined && !isPendingCopy(record);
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
