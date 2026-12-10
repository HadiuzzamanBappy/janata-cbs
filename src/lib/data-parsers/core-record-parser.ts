import {
  type CoreRecordData,
  coreRecordDataSchema,
  coreRecordIdsDataSchema,
  coreRecordListDataSchema,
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
 * One core record in the flat shape every parser and screen reads. Audit data is read beside
 * `record`, then inside it, until a core sample shows which one the core uses.
 */
function flattenRecord({ recordId, record, auditData }: CoreRecordData): FieldMap {
  const { auditData: nestedAudit, ...fields } = record;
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

/** The records of a flattened list reply (`{ records: [...] }`); `[]` for anything else. */
export function unwrapRecordsPayload<T = unknown>(data: unknown): T[] {
  const records = asFieldMap(data)?.records;
  return Array.isArray(records) ? (records as T[]) : [];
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
