import "server-only";

import { nowIsoDateTime } from "@/lib/core-utils";
import type { CoreWireReply } from "@/lib/data-schemas";
import { CbsRecordFunction, CbsRecordStatus, CoreStatus } from "@/types";
import { type ResolvedTable, toCoreRecord } from "../database-router";
import { coreFail, coreSuccess, DONE_MESSAGE } from "../response-factory";
import { isObject, type MockTransaction, recordIdOf } from "../transaction";
import { isReply, recordExists, recordIdRequired, recordNotFound, tableOf } from "./query-handlers";

type StoredRecord = Record<string, unknown>;

/** A stored record's stamp, the one item of its `auditData` list as the core keeps it; `{}` when none. */
const stampOf = (stored?: StoredRecord): StoredRecord => {
  const [stamp] = Array.isArray(stored?.auditData) ? stored.auditData : [];
  return isObject(stamp) ? stamp : {};
};

/** The record with `stamp` as its `auditData`. */
const stamped = (stored: StoredRecord, stamp: StoredRecord): StoredRecord => ({
  ...stored,
  auditData: [stamp],
});

/**
 * The new unauthorized copy of a save or hold: the whole record sent, stamped like the core does
 * (maker, channel and branch from the request context, never from the data; any `auditData` sent
 * is dropped). With `authLevel` 0 a save is authorized in the same step and goes live.
 */
function writeCopy(
  table: ResolvedTable,
  request: MockTransaction,
  recordId: string,
  status: typeof CbsRecordStatus.INAU | typeof CbsRecordStatus.IHLD,
): CoreWireReply {
  const { context, data } = request;
  const live = table.LIVE[recordId];
  const now = nowIsoDateTime();
  const zeroAuth = context.authLevel === 0 && status === CbsRecordStatus.INAU;
  const { auditData: _sent, ...record } = (data.record as StoredRecord | undefined) ?? {};
  const stored = stamped(record, {
    recordStatus: zeroAuth ? CbsRecordStatus.LIVE : status,
    currNumber: Number(stampOf(live).currNumber ?? 0) + 1,
    inputter: context.userId,
    inputDateTime: now,
    inputChannel: context.channel,
    ...(zeroAuth
      ? { authorizer: context.userId, authDateTime: now, authChannel: context.channel }
      : {}),
    verifiers: [],
    branchCode: context.branchCode,
  });
  if (zeroAuth) {
    table.LIVE[recordId] = stored;
    delete table.INAU[recordId];
  } else {
    table.INAU[recordId] = stored;
  }
  return coreSuccess(toCoreRecord(recordId, stored), DONE_MESSAGE, context.idempotencyKey);
}

/**
 * `PUT` + `A`: the pending copy goes live with the checker's stamp. No pending copy is `FOURZ13`;
 * a held draft can't be authorized (`TWOZ1`, transaction failed).
 */
function authorize(
  table: ResolvedTable,
  request: MockTransaction,
  recordId: string,
): CoreWireReply {
  const pending = table.INAU[recordId];
  if (!pending) return coreFail(CoreStatus.FOURZ13, `No pending copy of ${recordId}`);
  if (stampOf(pending).recordStatus === CbsRecordStatus.IHLD) {
    return coreFail(CoreStatus.TWOZ1, `${recordId} is held: commit it before authorizing`);
  }
  const stored = stamped(pending, {
    ...stampOf(pending),
    recordStatus: CbsRecordStatus.LIVE,
    authorizer: request.context.userId,
    authDateTime: nowIsoDateTime(),
    authChannel: request.context.channel,
  });
  table.LIVE[recordId] = stored;
  delete table.INAU[recordId];
  return coreSuccess(toCoreRecord(recordId, stored), DONE_MESSAGE, request.context.idempotencyKey);
}

/**
 * `DEL` + `D` and `REV` + `R`: an unauthorized copy is dropped (a delete, or a reject); otherwise
 * the live record leaves for the `DEL` bucket, a reversal stamped `REVE` (the core has no deleted
 * status, so a deleted record keeps its own).
 */
function remove(table: ResolvedTable, request: MockTransaction, recordId: string): CoreWireReply {
  if (table.INAU[recordId]) {
    delete table.INAU[recordId];
  } else if (table.LIVE[recordId]) {
    const live = table.LIVE[recordId];
    const isReversal = request.context.recordFunction === CbsRecordFunction.REVERSE;
    table.DEL[recordId] = isReversal
      ? stamped(live, { ...stampOf(live), recordStatus: CbsRecordStatus.REVE })
      : live;
    delete table.LIVE[recordId];
  } else {
    return recordNotFound(recordId, table);
  }
  return coreSuccess({ recordId }, DONE_MESSAGE, request.context.idempotencyKey);
}

/**
 * Every write: `PUT` + `N` (an ID no record has), `U` (one that exists, live or unauthorized),
 * `M` (either), `H` (hold the whole draft), `A` (authorize), `DEL` + `D`, `REV` + `R`. Four-Eyes
 * isn't checked here: `/api/proxy` refuses the maker before a request reaches the core.
 */
export function handleWrite(request: MockTransaction): CoreWireReply {
  const table = tableOf(request.context.controlName);
  if (isReply(table)) return table;
  const recordId = recordIdOf(request);
  if (!recordId) return recordIdRequired();
  const exists = Boolean(table.LIVE[recordId] || table.INAU[recordId]);

  switch (request.context.recordFunction) {
    case CbsRecordFunction.INSERT_ONLY:
      return exists
        ? recordExists(recordId, table)
        : writeCopy(table, request, recordId, CbsRecordStatus.INAU);
    case CbsRecordFunction.UPDATE:
      return exists
        ? writeCopy(table, request, recordId, CbsRecordStatus.INAU)
        : recordNotFound(recordId, table);
    case CbsRecordFunction.UPSERT:
      return writeCopy(table, request, recordId, CbsRecordStatus.INAU);
    case CbsRecordFunction.HOLD:
      return writeCopy(table, request, recordId, CbsRecordStatus.IHLD);
    case CbsRecordFunction.AUTHORIZE:
      return authorize(table, request, recordId);
    case CbsRecordFunction.DELETE:
    case CbsRecordFunction.REVERSE:
      return remove(table, request, recordId);
    default:
      return coreFail(
        CoreStatus.FOURZ0,
        `No write with function ${request.context.recordFunction}`,
      );
  }
}
