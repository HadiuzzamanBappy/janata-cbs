import "server-only";

import type { CoreWireReply } from "@/lib/data-schemas";
import { CbsAssociation, CbsListMode, CbsRecordFunction, CoreStatus } from "@/types";
import { type ResolvedTable, resolveTable, toCoreRecord } from "../database-router";
import { coreFail, coreSuccess } from "../response-factory";
import { type MockTransaction, recordIdOf } from "../transaction";

/** The table a request names, or the core's refusal of an unknown control (`FOURZ0`). */
export function tableOf(controlName: string): ResolvedTable | CoreWireReply {
  return resolveTable(controlName) ?? coreFail(CoreStatus.FOURZ0, `No table ${controlName}`);
}

export const isReply = (value: ResolvedTable | CoreWireReply): value is CoreWireReply =>
  "statusCode" in value;

/** The core's refusal of a request without the `recordId` it needs (`FOURZ18`). */
export const recordIdRequired = (): CoreWireReply =>
  coreFail(CoreStatus.FOURZ18, "Mandatory field empty: recordId");

/** The core's answer for a record no copy has (`FOURZ13`). */
export const recordNotFound = (recordId: string, table: ResolvedTable): CoreWireReply =>
  coreFail(CoreStatus.FOURZ13, `Record ${recordId} not found in ${table.name}`);

/**
 * `GET` + `S`, `I`, `A`, `D` or `R`: one record in the copy for that function. `S` reads the live
 * copy (a record never authorized has only its unauthorized copy); the others read the
 * unauthorized copy first, as the core returns the copy to edit, authorize, delete or reject. An
 * `association` names the one copy to read, as the proxy does (`askCore`).
 * No record is `FOURZ13`, except on `GET` + `I` of a table with user-defined IDs: the typed ID is
 * free, `TWOZ7`.
 */
export function handleRead(request: MockTransaction): CoreWireReply {
  const table = tableOf(request.context.controlName);
  if (isReply(table)) return table;
  const recordId = recordIdOf(request);
  if (!recordId) return recordIdRequired();

  const { recordFunction, association } = request.context;
  const live = association === CbsAssociation.UNA ? undefined : table.LIVE[recordId];
  const pending = association === CbsAssociation.LIVE ? undefined : table.INAU[recordId];
  const stored = recordFunction === CbsRecordFunction.SEE ? (live ?? pending) : (pending ?? live);
  if (stored) return coreSuccess(toCoreRecord(recordId, stored));
  return recordFunction === CbsRecordFunction.INPUT && table.model?.USERDEFINEID
    ? coreFail(CoreStatus.TWOZ7, `New ID Provided ${recordId}`)
    : recordNotFound(recordId, table);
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
 * (contained in the ID; a run of dots is a Temenos wildcard and ignored, a single dot is part of
 * the ID). `association` `UNA` lists only the unauthorized copies.
 */
export function handleList(request: MockTransaction): CoreWireReply {
  const table = tableOf(request.context.controlName);
  if (isReply(table)) return table;
  const query = (request.data.queryData ?? {}) as Record<string, unknown>;
  const pattern = String(query.idQuery ?? "").replace(/\.{2,}/g, "");
  const rows =
    request.context.association === CbsAssociation.UNA ? table.entries("INAU") : allRecords(table);
  const matched = rows.filter(([id]) => !pattern || id.includes(pattern));
  const page = pageOf(matched, query);
  const data =
    query.listMode === CbsListMode.IDS
      ? { recordIds: page.map(([id]) => id) }
      : { records: page.map(([id, stored]) => toCoreRecord(id, stored)) };
  return coreSuccess(data);
}

/** The core's refusal of an ID a record already has (`TWOZ3`, duplicate key). */
export const recordExists = (recordId: string, table: ResolvedTable): CoreWireReply =>
  coreFail(CoreStatus.TWOZ3, `Record ${recordId} already exists in ${table.name}`);

/**
 * `GET` + `ID`: a new record ID. A typed candidate is accepted when no record has it and refused
 * (`TWOZ3`) when one does; a table with user-defined IDs needs one (`FOURZ18`). Otherwise the next
 * free ID with the model's prefix.
 */
export function handleNewId(request: MockTransaction): CoreWireReply {
  const table = tableOf(request.context.controlName);
  if (isReply(table)) return table;
  const exists = (id: string) => Boolean(table.LIVE[id] || table.INAU[id]);
  const candidate = recordIdOf(request);
  if (candidate) {
    return exists(candidate)
      ? recordExists(candidate, table)
      : coreSuccess({ recordId: candidate });
  }
  if (table.model?.USERDEFINEID) return recordIdRequired();

  const prefix = table.model?.IDDEF?.[0]?.IDPREFIX || table.model?.PREFIX || table.name.slice(0, 2);
  let next = 1001;
  while (exists(`${prefix}${next}`)) next += 1;
  return coreSuccess({ recordId: `${prefix}${next}` });
}
