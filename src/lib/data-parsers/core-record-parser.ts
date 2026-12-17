import {
  type CoreRecordData,
  coreRecordDataSchema,
  coreRecordIdsDataSchema,
  coreRecordListDataSchema,
  type InquiryRow,
} from "@/lib/data-schemas";
import { CbsRecordStatus } from "@/types";

/* -------------------------------------------------------------------------- */
/* REST Core Record Flattener                                                 */
/* -------------------------------------------------------------------------- */

type FieldMap = Record<string, unknown>;

const asFieldMap = (v: unknown): FieldMap | undefined =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as FieldMap) : undefined;

/**
 * Audit data, cleaned up once: `null` and `""` fields are dropped, and a block with nothing left
 * (missing, `null`, `{}`) is no audit (`undefined`). Nothing above this ever checks for `null`.
 */
function cleanAuditData(audit: unknown): FieldMap | undefined {
  const block = asFieldMap(audit);
  if (!block) return undefined;
  const kept = Object.entries(block).filter(([, value]) => value !== null && value !== "");
  return kept.length > 0 ? Object.fromEntries(kept) : undefined;
}

/**
 * One core record in the flat shape every parser and screen reads; the core's `recordId` wins
 * over a field of the same name. Audit data is read beside `record`, then inside it, until a core
 * reply that carries audit data shows which one the core uses.
 */
function flattenRecord({ recordId, record, auditData }: CoreRecordData): FieldMap {
  const { recordId: _fieldId, auditData: nestedAudit, ...fields } = record;
  const audit = cleanAuditData(auditData) ?? cleanAuditData(nestedAudit);
  return { recordId, ...fields, ...(audit ? { auditData: audit } : {}) };
}

/**
 * Flattens the `data` of a REST core reply into the shape the app reads:
 * - one record `{ recordId, record, auditData? }` → `{ recordId, ...record, auditData? }`
 * - a list `{ records: [...] }` → `{ records: [flat, ...] }`
 * - IDs `{ recordIds: [...] }` → `{ records: [{ recordId }, ...] }`, as the record finder reads
 * - anything else (for example `{ recordId }` from `GET` + `ID`) unchanged
 */
export function flattenCoreData(data: unknown): unknown {
  const one = coreRecordDataSchema.safeParse(data);
  if (one.success) return flattenRecord(one.data);
  const list = coreRecordListDataSchema.safeParse(data);
  if (list.success) return { records: list.data.records.map(flattenRecord) };
  const ids = coreRecordIdsDataSchema.safeParse(data);
  if (ids.success) return { records: ids.data.recordIds.map((recordId) => ({ recordId })) };
  return data;
}

/** The records of a flattened list reply (`{ records: [...] }`), plain objects only; `[]` for anything else. */
export function unwrapRecordsPayload(data: unknown): FieldMap[] {
  const records = asFieldMap(data)?.records;
  return Array.isArray(records)
    ? records.filter((item): item is FieldMap => asFieldMap(item) !== undefined)
    : [];
}

/**
 * The rows of a flattened inquiry search (`GET` + `Q`) reply, keyed by the core's `recordId` (the
 * key a row button's `@ID` opens), or "" when a row has none: a key is never taken from a column.
 * Runs once, in the BFF proxy; clients receive the rows and only validate them.
 */
export function parseInquiryRecords(data: unknown): InquiryRow[] {
  return unwrapRecordsPayload(data).map((row) => ({
    ...row,
    recordId: typeof row.recordId === "string" ? row.recordId : "",
  }));
}

/** The maker (`auditData.recInputter`) of a flat record; undefined when none is recorded. */
export function extractRecordInputter(data: unknown): string | undefined {
  const inputter = asFieldMap(asFieldMap(data)?.auditData)?.recInputter;
  return typeof inputter === "string" && inputter.trim() ? inputter.trim() : undefined;
}

/** True when a flat record is an unauthorized copy (pending `UA` or held `HLD`) by the status the core sent. */
export function isPendingCopy(record: unknown): boolean {
  const status = asFieldMap(asFieldMap(record)?.auditData)?.recStatus;
  return status === CbsRecordStatus.UA || status === CbsRecordStatus.HLD;
}
