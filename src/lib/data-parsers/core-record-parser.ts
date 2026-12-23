import {
  type AuditStamp,
  auditDataSchema,
  type CoreRecord,
  type CoreReply,
  coreRecordIdsDataSchema,
  coreRecordSchema,
  coreRecordsDataSchema,
  isReplyDone,
  recordStatusOf,
} from "@/lib/data-schemas";
import { PENDING_RECORD_STATUSES } from "@/types";

/* -------------------------------------------------------------------------- */
/* Readers of the core's `data`, as it came                                   */
/* -------------------------------------------------------------------------- */

/**
 * The record of a one-record reply (`GET` + an open function, or a write): `{ recordId, record }`,
 * the audit block inside `record`; `undefined` for any other `data` (`null` on a 207, the
 * `{ recordId }` of a new ID).
 */
export function readCoreRecord(data: unknown): CoreRecord | undefined {
  const parsed = coreRecordSchema.safeParse(data);
  return parsed.success ? parsed.data : undefined;
}

/**
 * The record of a done reply (`isReplyDone`, as `readCoreRecord` reads its `data`); `undefined` for
 * a refusal, so a failed reply never reads as a record.
 */
export function readReplyRecord(reply: CoreReply): CoreRecord | undefined {
  return isReplyDone(reply) ? readCoreRecord(reply.data) : undefined;
}

/**
 * The records of a list (`GET` + `L`, `RECORDS`) or search (`GET` + `Q`) reply, `{ records: [...] }`,
 * each `{ recordId, record }`; a row that isn't one is left out, and any other `data` reads `[]`.
 */
export function readCoreRecords(data: unknown): CoreRecord[] {
  const parsed = coreRecordsDataSchema.safeParse(data);
  if (!parsed.success) return [];
  return parsed.data.records.flatMap((row) => readCoreRecord(row) ?? []);
}

/** The IDs of a `GET` + `L` (`IDS`) reply, `{ recordIds: [...] }`; `[]` for any other `data`. */
export function readCoreRecordIds(data: unknown): string[] {
  const parsed = coreRecordIdsDataSchema.safeParse(data);
  return parsed.success ? parsed.data.recordIds : [];
}

/**
 * The audit stamp of an `auditData` column as it came (a record's, or a form's values); undefined
 * when there is none or the column isn't the core's audit block (a list of one stamp).
 */
export function readAuditStamp(auditData: unknown): AuditStamp | undefined {
  const parsed = auditDataSchema.safeParse(auditData);
  return parsed.success ? parsed.data?.[0] : undefined;
}

/** The maker (the stamp's `inputter`) of a record; undefined when none is recorded. */
export function extractRecordInputter(record: CoreRecord | undefined): string | undefined {
  const inputter = readAuditStamp(record?.record.auditData)?.inputter?.trim();
  return inputter || undefined;
}

/**
 * True when a record may be an unauthorized copy: its status is one of the core's pending ones, or
 * its audit block can't be read (never taken for live). No audit block reads as `LIVE`.
 */
export function isPendingCopy(record: CoreRecord | undefined): boolean {
  if (!record) return false;
  const audit = auditDataSchema.safeParse(record.record.auditData);
  if (!audit.success) return true;
  return PENDING_RECORD_STATUSES.includes(recordStatusOf(audit.data?.[0]));
}
