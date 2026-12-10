import "server-only";

import type { CoreReply } from "@/lib/data-schemas";
import { CbsListMode, CbsRecordFunction } from "@/types";
import { type ResolvedTable, resolveTable, toCoreRecord } from "../database-router";
import { coreFail, coreSuccess, MOCK_STATUS } from "../response-factory";
import { type MockTransaction, recordIdOf } from "../transaction";

/** The table a request names, or the 404 the core answers for an unknown control. */
export function tableOf(controlName: string): ResolvedTable | CoreReply {
  return resolveTable(controlName) ?? coreFail(MOCK_STATUS.NOT_FOUND, `No table ${controlName}`);
}

export const isReply = (value: ResolvedTable | CoreReply): value is CoreReply =>
  "statusCode" in value;

/**
 * `GET` + `S`, `I`, `A`, `D` or `R`: one record in the copy for that function. `S` reads the live
 * copy (a record never authorized has only its unauthorized copy); the others read the
 * unauthorized copy first, as the core returns the copy to edit, authorize, delete or reject.
 */
export function handleRead(request: MockTransaction): CoreReply {
  const table = tableOf(request.context.controlName);
  if (isReply(table)) return table;
  const recordId = recordIdOf(request);
  if (!recordId) return coreFail(MOCK_STATUS.BAD_REQUEST, "recordId is required");

  const live = table.LIVE[recordId];
  const pending = table.INAU[recordId];
  const stored =
    request.context.recordFunction === CbsRecordFunction.SEE
      ? (live ?? pending)
      : (pending ?? live);
  if (!stored) {
    return coreFail(MOCK_STATUS.NOT_FOUND, `Record ${recordId} not found in ${table.name}`);
  }
  return coreSuccess(toCoreRecord(recordId, stored), "Transaction completed successfully.");
}

/** Every record of the table: the live copies, then records that exist only unauthorized. */
function allRecords(table: ResolvedTable) {
  const live = table.entries("LIVE");
  const liveIds = new Set(live.map(([id]) => id));
  return [...live, ...table.entries("INAU").filter(([id]) => !liveIds.has(id))];
}

const positive = (value: unknown, fallback: number) =>
  Number.isInteger(value) && (value as number) > 0 ? (value as number) : fallback;

/** One page of `items`: `curPage` from 1, `perPage` all when absent. */
export function pageOf<T>(items: T[], query: Record<string, unknown>): T[] {
  const perPage = positive(query.perPage, items.length || 1);
  const start = (positive(query.curPage, 1) - 1) * perPage;
  return items.slice(start, start + perPage);
}

/**
 * `GET` + `L`: one page of whole records (`RECORDS`) or of IDs (`IDS`), filtered by `idQuery`
 * (contained in the ID; Temenos wildcard dots ignored).
 */
export function handleList(request: MockTransaction): CoreReply {
  const table = tableOf(request.context.controlName);
  if (isReply(table)) return table;
  const query = (request.data.queryData ?? {}) as Record<string, unknown>;
  const pattern = String(query.idQuery ?? "")
    .replace(/\.+/g, "")
    .trim()
    .toUpperCase();
  const matched = allRecords(table).filter(([id]) => !pattern || id.includes(pattern));
  const page = pageOf(matched, query);
  const data =
    query.listMode === CbsListMode.IDS
      ? { recordIds: page.map(([id]) => id) }
      : { records: page.map(([id, stored]) => toCoreRecord(id, stored)) };
  return coreSuccess(data, "Transaction completed successfully.");
}

/**
 * `GET` + `ID`: a new record ID. A typed candidate is accepted when no record has it and refused
 * (409) when one does; a table with user-defined IDs needs one (400). Otherwise the next free ID
 * with the model's prefix.
 */
export function handleNewId(request: MockTransaction): CoreReply {
  const table = tableOf(request.context.controlName);
  if (isReply(table)) return table;
  const exists = (id: string) => Boolean(table.LIVE[id] || table.INAU[id]);
  const candidate = recordIdOf(request);
  if (candidate) {
    return exists(candidate)
      ? coreFail(MOCK_STATUS.CONFLICT, `Record ${candidate} already exists in ${table.name}`)
      : coreSuccess({ recordId: candidate }, "Transaction completed successfully.");
  }
  if (table.model?.USERDEFINEID) {
    return coreFail(MOCK_STATUS.BAD_REQUEST, `${table.name} needs a record ID typed by the user`);
  }

  const prefix = table.model?.IDDEF?.IDPREFIX || table.model?.PREFIX || table.name.slice(0, 2);
  let next = 1001;
  while (exists(`${prefix}${next}`)) next += 1;
  return coreSuccess({ recordId: `${prefix}${next}` }, "Transaction completed successfully.");
}
