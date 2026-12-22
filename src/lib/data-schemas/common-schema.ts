/**
 * The shared request and reply contracts, in the order a request travels: the building blocks,
 * the browser's request to `/api/proxy` (strict), the envelope sent to the core, the core's reply
 * envelope (every route answers in it too) with what a reply means, and the records inside it with
 * their audit stamps.
 */

import { z } from "zod";
import {
  CbsRecordStatus,
  CORE_RECORD_STATUSES,
  CoreOutcome,
  CoreResponseStatus,
  type CoreStatus,
  coreOutcome,
  isAllowedPair,
  isCbsMutationRequest,
} from "@/types";

/** Highest authorization level a record can need (`0` = no authorization). */
export const MAX_AUTH_LEVEL = 9;

/** The authorization level of a config record that sets none. */
export const DEFAULT_AUTH_LEVEL = 1;

/** A request's `authLevel` and a model's `AUTHLEVEL`: a whole number from 0 to `MAX_AUTH_LEVEL`. */
export const authLevelSchema = z.number().int().min(0).max(MAX_AUTH_LEVEL);

/**
 * A stored auth level as a config record holds it (a model's `AUTHLEVEL`, a form's `authNumber`):
 * missing or cleared (`""`, `null`) reads as `DEFAULT_AUTH_LEVEL`. The save rules check the range.
 */
export const storedAuthLevelSchema = z.preprocess(
  (v) => (v === "" || v === null ? undefined : v),
  z.coerce.number().default(DEFAULT_AUTH_LEVEL),
);

/** The core's `servicePath`. Reserved: it always routes to `CORE_URL`. */
export const DEFAULT_SERVICE = "default";

/** A service name (jar name = DB `servicePath` = `SERVICE_<NAME>_URL`): letters and digits. */
export const SERVICE_NAME_PATTERN = /^[A-Za-z0-9]+$/;

/**
 * Only a pair in `CBS_REQUEST_PAIRS` gets through: a crafted request can't send something the
 * core doesn't serve, or skip the BFF's save rules, rights check and idempotency check.
 */
const enforceAllowedPair = (
  val: { requestType: string; recordFunction: string },
  ctx: z.RefinementCtx,
) => {
  if (!isAllowedPair(val.requestType, val.recordFunction)) {
    ctx.addIssue({
      code: "custom",
      path: ["recordFunction"],
      message: `Request type ${val.requestType} can't carry record function '${val.recordFunction}'`,
    });
  }
};

/** A write (`PUT`, `DEL`, `REV`) must carry an idempotency key. */
const enforceMutationIdempotency = (
  val: { requestType: string; idempotencyKey?: string },
  ctx: z.RefinementCtx,
) => {
  if (isCbsMutationRequest(val.requestType) && !val.idempotencyKey) {
    ctx.addIssue({
      code: "custom",
      path: ["idempotencyKey"],
      message: "UUIDv4 idempotencyKey is required for mutation requests",
    });
  }
};

/**
 * The browser's request to `/api/proxy`, checked before anything else. Strict: an unknown key is
 * refused, so the browser can't send `userId` or `branchCode` (the proxy takes them from the session).
 */
export const cbsWirePayloadSchema = z
  .strictObject({
    idempotencyKey: z.uuid("Idempotency key must be a valid UUID").optional(),
    requestType: z.string().trim().toUpperCase(),
    /** Missing only on an inquiry search (`GET` + `Q`): the proxy takes the saved inquiry's table. */
    controlName: z.string().trim().toUpperCase().optional(),
    recordFunction: z.string().trim().toUpperCase(),
    recordId: z.string().trim().toUpperCase().optional(),
    authLevel: authLevelSchema.optional(),
    /** Missing means the core (`DEFAULT_SERVICE`). */
    servicePath: z
      .string()
      .trim()
      .regex(SERVICE_NAME_PATTERN, "Service path must be a service name")
      .optional(),
    data: z.record(z.string(), z.unknown()).optional(),
  })
  .superRefine(enforceAllowedPair)
  .superRefine(enforceMutationIdempotency);
export type CbsWirePayload = z.infer<typeof cbsWirePayloadSchema>;

/**
 * The envelope `/api/proxy` builds (`buildCoreEnvelope`) from a checked request, with user,
 * branch and channel from the session and config. `toCoreRequest` turns it into the REST body.
 */
export type CoreEnvelope = {
  // What the browser asked for
  servicePath: string;
  requestType: string;
  /** `""` only on an inquiry search until the proxy fills in the saved inquiry's table */
  controlName: string;
  recordFunction: string;
  /** `""` on a list, an inquiry search, or a new ID with no candidate typed */
  recordId: string;
  authLevel: number;
  /** Writes only (`PUT`, `DEL`, `REV`) */
  idempotencyKey?: string;
  // What the server fills in
  userId: string;
  branchCode: string;
  channel: string;
  clientIp: string;
  dateTime: string;
  data: Record<string, unknown>;
};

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

/**
 * A record's audit stamp, in the core's names (`AuditDataField`): status, version, maker, checker
 * and branch, the fields the app reads. Each may be missing or `null` (read as missing); the core's
 * other audit fields (channels, verifiers, auditor, department) are dropped. Times are as the core
 * sent them, with or without an offset (`toIsoDateTime` reads both).
 */
export const auditStampSchema = z.object({
  recordStatus: missingWhenNull(z.enum(CORE_RECORD_STATUSES)),
  currNumber: missingWhenNull(z.number().int().nonnegative()),
  inputter: missingWhenNull(z.string()),
  inputDateTime: missingWhenNull(z.string()),
  authorizer: missingWhenNull(z.string()),
  authDateTime: missingWhenNull(z.string()),
  branchCode: missingWhenNull(z.string()),
});
export type AuditStamp = z.infer<typeof auditStampSchema>;

/**
 * A record's `auditData` column as the core stores it: one object, the stamp (missing for a record
 * never saved; `null` reads as missing). Anything else, a list included, isn't an audit block.
 */
export const auditDataSchema = missingWhenNull(auditStampSchema);

/** A stamp's status as the core reads it: a missing one is `LIVE`. */
export function recordStatusOf(stamp: AuditStamp | undefined): CbsRecordStatus {
  return stamp?.recordStatus ?? CbsRecordStatus.LIVE;
}

/** `data` of a `GET` + `L` (`IDS`) reply. */
export const coreRecordIdsDataSchema = z.object({
  recordIds: z.array(z.string()),
});
