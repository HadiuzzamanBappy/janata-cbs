import "server-only";

import type { CoreWireReply } from "@/lib/data-schemas";
import { CbsAssociation } from "@/types";
import { toCoreRecord } from "../database-router";
import { coreSuccess } from "../response-factory";
import type { MockTransaction } from "../transaction";
import { isReply, pageOf, tableOf } from "./query-handlers";

type Row = Record<string, unknown>;

/** One condition of the search, as the proxy sends it to the core (`toCoreQueryData`). */
interface QueryCondition {
  queryField: string;
  queryOperator: string;
  /** A list of two values for `bt` */
  queryValue: string | [string, string];
}

/** A row's value for a field: exact key, then case-insensitive, then a dotted path (a list by its first item). */
function fieldValue(row: Row, name: string): unknown {
  if (name in row) return row[name];
  const key = Object.keys(row).find((k) => k.toLowerCase() === name.toLowerCase());
  if (key) return row[key];
  return name.split(".").reduce<unknown>((node, part) => {
    const item = Array.isArray(node) ? node[0] : node;
    return item && typeof item === "object" ? (item as Row)[part] : undefined;
  }, row);
}

function compare(a: string, b: string): number {
  const na = Number(a);
  const nb = Number(b);
  if (a !== "" && b !== "" && !Number.isNaN(na) && !Number.isNaN(nb)) return na - nb;
  return a.localeCompare(b);
}

/** The core's operators, applied as an operator reads them (values ignore case). */
function matches(row: Row, { queryField, queryOperator, queryValue }: QueryCondition): boolean {
  const raw = fieldValue(row, queryField);
  const cell = raw === undefined || raw === null ? "" : String(raw).toLowerCase();
  const [value = "", to = ""] = [queryValue].flat().map((v) => String(v).toLowerCase());
  switch (queryOperator.toLowerCase()) {
    case "eq":
      return cell === value;
    case "ne":
      return cell !== value;
    case "gt":
      return compare(cell, value) > 0;
    case "ge":
      return compare(cell, value) >= 0;
    case "lt":
      return compare(cell, value) < 0;
    case "le":
      return compare(cell, value) <= 0;
    case "bt":
      return compare(cell, value) >= 0 && compare(cell, to) <= 0;
    case "lk": {
      const pattern = value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/%/g, ".*");
      return new RegExp(`^${pattern}$`).test(cell);
    }
    default:
      return false;
  }
}

/**
 * `GET` + `Q`: the search `/api/proxy` built from the saved inquiry. `controlName` is the
 * controller's table (`data.association` `UNA`, or `MODEL$UNA`, reads its unauthorized copies) and
 * `data.queryData` the full filter (branch pin, fixed selection, operator filters). One page of `{ records }`.
 */
export function handleQuery(request: MockTransaction): CoreWireReply {
  const { controlName } = request.context;
  const table = tableOf(controlName);
  if (isReply(table)) return table;

  const conditions = Array.isArray(request.data.queryData)
    ? (request.data.queryData as QueryCondition[])
    : [];
  const unauthorized =
    request.data.association === CbsAssociation.UNA || controlName.endsWith("$UNA");
  const matched = table
    .entries(unauthorized ? "INAU" : "LIVE")
    .filter(([id, stored]) => conditions.every((c) => matches({ recordId: id, ...stored }, c)));
  return coreSuccess({
    records: pageOf(matched, request.data).map(([id, stored]) => toCoreRecord(id, stored)),
  });
}
