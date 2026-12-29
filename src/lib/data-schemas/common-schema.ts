/**
 * The shared building blocks (auth level, service names) and the reply side: the core's reply
 * envelope (every route answers in it too) with what a reply means, and the records inside it with
 * their audit stamps. The request side is in `request-schema.ts`.
 */

import { z } from "zod";
import {
  CbsRecordStatus,
  CORE_RECORD_STATUSES,
  CoreOutcome,
  CoreResponseStatus,
  type CoreStatus,
  coreOutcome,
} from "@/types";

/** Highest authorization level the core takes (`0` = no authorization); it can't load a model above it. */
export const MAX_AUTH_LEVEL = 5;

/** The authorization level of a model that sets none. */
export const DEFAULT_AUTH_LEVEL = 1;

/** A request's `authLevel` and a model's `AUTHLEVEL`: a whole number from 0 to `MAX_AUTH_LEVEL`. */
export const authLevelSchema = z.number().int().min(0).max(MAX_AUTH_LEVEL);

/** A cleared stored level (`""`, `null`) is a missing one. */
const clearedToMissing = (value: unknown) => (value === "" || value === null ? undefined : value);

/**
 * A model's stored `AUTHLEVEL`: missing or cleared reads as `DEFAULT_AUTH_LEVEL`, as the core can't
 * load a model without one. The save rules check the range.
 */
export const storedAuthLevelSchema = z.preprocess(
  clearedToMissing,
  z.coerce.number().default(DEFAULT_AUTH_LEVEL),
);

/**
 * A form's stored `authNumber`: missing or cleared stays missing, so the model's level applies. A
 * default here would lower a stricter model without anyone choosing it. The save rules check the range.
 */
export const storedFormAuthLevelSchema = z.preprocess(
  clearedToMissing,
  z.coerce.number().optional(),
);

/** The core's `servicePath`. Reserved: it always routes to `CORE_URL`. */
export const DEFAULT_SERVICE = "default";

/** A service name (jar name = DB `servicePath` = `SERVICE_<NAME>_URL`): letters and digits. */
export const SERVICE_NAME_PATTERN = /^[A-Za-z0-9]+$/;

/** One item of a reply's `errors`: the `Status` name in `code`, and the field it is about. */
export interface CoreError {
  readonly code: string;
  readonly field?: string;
  /** The core puts a stack trace here: `sendToCore` drops it before a reply leaves the server */
  readonly message?: string;
}

/**
 * The core's reply envelope. Every route answers in it too, so the browser reads one shape.
 * `statusCode` is the core's response code (`CoreStatus`), not an HTTP status; decide by it
 * (`coreOutcome`), never by the `status` word.
 */
export interface CoreReply<T = unknown> {
  /** A `CoreResponseStatus` word; informational */
  readonly status: string;
  readonly statusCode: number;
  readonly idempotencyKey?: string;
  readonly message?: string;
  readonly data?: T;
  readonly errors?: readonly CoreError[];
  readonly timestamp: string;
}

/**
 * A value the core sends as `null` or leaves out: read as missing (an optional key), so nothing
 * above checks `null`.
 */
const missingWhenNull = <T extends z.ZodType>(schema: T) =>
  schema
    .nullish()
    .transform((value) => value ?? undefined)
    .optional();

const coreErrorSchema = z.object({
  code: z.string(),
  field: missingWhenNull(z.string()),
  message: missingWhenNull(z.string()),
});

/**
 * The reply of the REST core and of every microservice, as it comes over the wire: `null` values
 * read as missing, keys beyond these are dropped.
 */
export const coreReplySchema = z.object({
  status: z.string(),
  statusCode: z.number().int(),
  idempotencyKey: missingWhenNull(z.string()),
  message: missingWhenNull(z.string()),
  data: missingWhenNull(z.unknown()),
  errors: missingWhenNull(z.array(coreErrorSchema)),
  timestamp: z.string(),
}) satisfies z.ZodType<CoreReply>;

/** A reply as it travels on the wire, before `coreReplySchema` reads it (`null` values included). */
export type CoreWireReply = z.input<typeof coreReplySchema>;

/** Whether the core did what was asked: 200, or 202 for a repeated key that already succeeded. */
export function isReplyDone(reply: Pick<CoreReply, "statusCode">): boolean {
  return coreOutcome(reply.statusCode) === CoreOutcome.DONE;
}

/**
 * Whether a read (`GET` + an open function) found no record: the core says so (413), offers the
 * typed ID for a new record (207, on `GET` + `I`), or is done without one.
 */
export function isRecordMissing(reply: Pick<CoreReply, "statusCode" | "data">): boolean {
  const outcome = coreOutcome(reply.statusCode);
  return (
    outcome === CoreOutcome.NOT_FOUND ||
    outcome === CoreOutcome.NEW_RECORD ||
    (outcome === CoreOutcome.DONE && !reply.data)
  );
}

/** Whether the core permits a new record with the typed ID (207, on `GET` + `I`); nothing else does. */
export function isNewIdOffered(reply: Pick<CoreReply, "statusCode">): boolean {
  return coreOutcome(reply.statusCode) === CoreOutcome.NEW_RECORD;
}

/** The text a reply gives the operator: its message, else its errors' messages. */
export function describeReply(reply: Pick<CoreReply, "message" | "errors">): string {
  if (reply.message) return reply.message;
  return (reply.errors ?? [])
    .map((error) => error.message)
    .filter(Boolean)
    .join("; ");
}

interface CoreReplyParts<T> {
  readonly message?: string;
  readonly data?: T;
  /** Every issue found; a failure given none names its own code once */
  readonly errors?: readonly CoreError[];
  readonly idempotencyKey?: string;
}

/**
 * A reply in the core's envelope built outside the core (a route, the browser transport): the
 * row's code, `SUCCESS` when it is done and `FAILED` otherwise, and the time now.
 */
export function buildCoreReply<T = unknown>(
  status: CoreStatus,
  { message = "", data, errors, idempotencyKey }: CoreReplyParts<T> = {},
): CoreReply<T> {
  const done = coreOutcome(status.code) === CoreOutcome.DONE;
  return {
    status: done ? CoreResponseStatus.SUCCESS : CoreResponseStatus.FAILED,
    statusCode: status.code,
    ...(idempotencyKey ? { idempotencyKey } : {}),
    message,
    ...(data === undefined ? {} : { data }),
    errors: errors ?? (done ? [] : [{ code: status.name }]),
    timestamp: new Date().toISOString(),
  };
}

/**
 * One record as the core sends it: `data` of a one-record reply (`GET` + an open function, or a
 * write), and each row of a list (`GET` + `L`, `RECORDS`) or search (`GET` + `Q`). `record` holds
 * the model's columns, the audit block (`auditData`) among them. Screens read this shape as it
 * came: nothing reshapes it on the way. A record without an ID isn't one.
 */
export const coreRecordSchema = z.object({
  recordId: z.string().regex(/\S/),
  record: z.record(z.string(), z.unknown()),
});
export type CoreRecord = z.infer<typeof coreRecordSchema>;

/** Audit text the app only shows: anything but text reads as missing, so it never hides the maker. */
const shownAuditText = z.string().optional().catch(undefined);

/** One verification step of a record. */
const auditVerifierSchema = z.object({
  verifier: shownAuditText,
  verifiedDateTime: shownAuditText,
  verificationChannel: shownAuditText,
});
export type AuditVerifier = z.infer<typeof auditVerifierSchema>;

/**
 * A record's audit stamp: every sub-column of the core's `auditData` column, in its names. Each may be
 * missing or `null` (read as missing). Times are as the core sent them, with or without an offset
 * (`toIsoDateTime` reads both).
 */
export const auditStampSchema = z.object({
  recordStatus: missingWhenNull(z.enum(CORE_RECORD_STATUSES)),
  currNumber: missingWhenNull(z.number().int().nonnegative()),
  inputter: missingWhenNull(z.string()),
  inputDateTime: missingWhenNull(z.string()),
  authorizer: missingWhenNull(z.string()),
  authDateTime: missingWhenNull(z.string()),
  branchCode: missingWhenNull(z.string()),
  inputChannel: shownAuditText,
  authChannel: shownAuditText,
  verifiers: z.array(auditVerifierSchema).optional().catch(undefined),
  auditor: shownAuditText,
  auditDateTime: shownAuditText,
  auditChannel: shownAuditText,
  department: shownAuditText,
  orgUnit: shownAuditText,
  deletedBy: shownAuditText,
  deleteDateTime: shownAuditText,
  deleteChannel: shownAuditText,
});
export type AuditStamp = z.infer<typeof auditStampSchema>;

/** The column the core adds to every model and stamps itself; no form edits it, no save sends it. */
export const AUDIT_COLUMN = "auditData";

/**
 * A record's `auditData` column as the core stores it: a list of one item, the stamp (missing or
 * empty for a record never saved; `null` reads as missing). Anything else, a bare object or a
 * second item included, isn't an audit block. Read the stamp with `readAuditStamp`.
 */
export const auditDataSchema = missingWhenNull(z.array(auditStampSchema).max(1));

/** A stamp's status as the core reads it: a missing one is `LIVE`. */
export function recordStatusOf(stamp: AuditStamp | undefined): CbsRecordStatus {
  return stamp?.recordStatus ?? CbsRecordStatus.LIVE;
}

/** `data` of a `GET` + `L` (`IDS`) reply. */
export const coreRecordIdsDataSchema = z.object({
  recordIds: z.array(z.string()),
});

/** The `data` of a list (`RECORDS`) or search reply: `{ records: [...] }`, each row read on its own. */
export const coreRecordsDataSchema = z.object({
  records: z.array(z.unknown()),
});
