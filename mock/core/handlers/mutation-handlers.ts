import "server-only";

import { nowIsoDateTime } from "@/lib/core-utils";
import type { CoreReply } from "@/lib/data-schemas";
import { CbsRecordFunction, CbsRecordStatus } from "@/types";
import { type ResolvedTable, toCoreRecord } from "../database-router";
import { coreFail, coreSuccess, MOCK_STATUS } from "../response-factory";
import { type MockTransaction, recordIdOf } from "../transaction";
import { isReply, tableOf } from "./query-handlers";

type StoredRecord = Record<string, unknown>;

const auditOf = (stored?: StoredRecord): StoredRecord =>
  (stored?.auditData as StoredRecord | undefined) ?? {};

const DONE = "Transaction completed successfully.";

/**
 * The new unauthorized copy of a save or hold: the whole record sent, stamped like the core does
 * (maker and branch from the request context, never from the data). With `authLevel` 0 a save
 * is authorized in the same step and goes live.
 */
function writeCopy(
  table: ResolvedTable,
  request: MockTransaction,
  recordId: string,
  status: typeof CbsRecordStatus.UA | typeof CbsRecordStatus.HLD,
): CoreReply {
  const { context, data } = request;
  const live = table.LIVE[recordId];
  const now = nowIsoDateTime();
  const zeroAuth = context.authLevel === 0 && status === CbsRecordStatus.UA;
  const stored: StoredRecord = {
    ...((data.record as StoredRecord | undefined) ?? {}),
    auditData: {
      recStatus: zeroAuth ? CbsRecordStatus.AU : status,
      recCurrNumber: Number(auditOf(live).recCurrNumber ?? 0) + 1,
      recInputter: context.userId,
      recInputTime: now,
      recBranchCode: context.branchCode,
      ...(zeroAuth ? { recAuthorizer: context.userId, recAuthTime: now } : {}),
    },
  };
  if (zeroAuth) {
    table.LIVE[recordId] = stored;
    delete table.INAU[recordId];
  } else {
    table.INAU[recordId] = stored;
  }
  return coreSuccess(toCoreRecord(recordId, stored), DONE, context.idempotencyKey);
}

/** `PUT` + `A`: the pending copy goes live with the checker's stamp; a held draft can't. */
function authorize(table: ResolvedTable, request: MockTransaction, recordId: string): CoreReply {
  const pending = table.INAU[recordId];
  if (!pending) return coreFail(MOCK_STATUS.NOT_FOUND, `No pending copy of ${recordId}`);
  if (auditOf(pending).recStatus === CbsRecordStatus.HLD) {
    return coreFail(MOCK_STATUS.CONFLICT, `${recordId} is held: commit it before authorizing`);
  }
  const stored: StoredRecord = {
    ...pending,
    auditData: {
      ...auditOf(pending),
      recStatus: CbsRecordStatus.AU,
      recAuthorizer: request.context.userId,
      recAuthTime: nowIsoDateTime(),
    },
  };
  table.LIVE[recordId] = stored;
  delete table.INAU[recordId];
  return coreSuccess(toCoreRecord(recordId, stored), DONE, request.context.idempotencyKey);
}

/**
 * `DEL` + `D` and `REV` + `R`: an unauthorized copy is dropped (a delete, or a reject); otherwise
 * the live record leaves with the status, kept in the `DEL` bucket.
 */
function remove(
  table: ResolvedTable,
  request: MockTransaction,
  recordId: string,
  status: typeof CbsRecordStatus.DEL | typeof CbsRecordStatus.REV,
): CoreReply {
  if (table.INAU[recordId]) {
    delete table.INAU[recordId];
  } else if (table.LIVE[recordId]) {
    const live = table.LIVE[recordId];
    table.DEL[recordId] = { ...live, auditData: { ...auditOf(live), recStatus: status } };
    delete table.LIVE[recordId];
  } else {
    return coreFail(MOCK_STATUS.NOT_FOUND, `Record ${recordId} not found in ${table.name}`);
  }
  return coreSuccess({ recordId }, DONE, request.context.idempotencyKey);
}

/**
 * Every write: `PUT` + `N` (an ID no record has), `U` (one that exists, live or unauthorized),
 * `M` (either), `H` (hold the whole draft), `A` (authorize), `DEL` + `D`, `REV` + `R`. Four-Eyes
 * isn't checked here: `/api/proxy` refuses the maker before a request reaches the core.
 */
export function handleWrite(request: MockTransaction): CoreReply {
  const table = tableOf(request.context.controlName);
  if (isReply(table)) return table;
  const recordId = recordIdOf(request);
  if (!recordId) return coreFail(MOCK_STATUS.BAD_REQUEST, "recordId is required");
  const exists = Boolean(table.LIVE[recordId] || table.INAU[recordId]);

  switch (request.context.recordFunction) {
    case CbsRecordFunction.INSERT_ONLY:
      return exists
        ? coreFail(MOCK_STATUS.CONFLICT, `Record ${recordId} already exists in ${table.name}`)
        : writeCopy(table, request, recordId, CbsRecordStatus.UA);
    case CbsRecordFunction.UPDATE:
      return exists
        ? writeCopy(table, request, recordId, CbsRecordStatus.UA)
        : coreFail(MOCK_STATUS.NOT_FOUND, `Record ${recordId} not found in ${table.name}`);
    case CbsRecordFunction.UPSERT:
      return writeCopy(table, request, recordId, CbsRecordStatus.UA);
    case CbsRecordFunction.HOLD:
      return writeCopy(table, request, recordId, CbsRecordStatus.HLD);
    case CbsRecordFunction.AUTHORIZE:
      return authorize(table, request, recordId);
    case CbsRecordFunction.DELETE:
      return remove(table, request, recordId, CbsRecordStatus.DEL);
    case CbsRecordFunction.REVERSE:
      return remove(table, request, recordId, CbsRecordStatus.REV);
    default:
      return coreFail(
        MOCK_STATUS.BAD_REQUEST,
        `No write with function ${request.context.recordFunction}`,
      );
  }
}
