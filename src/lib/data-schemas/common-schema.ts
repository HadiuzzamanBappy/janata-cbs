import { z } from "zod";
import { CBS_RECORD_STATUSES, isAllowedPair, isCbsMutationRequest } from "@/types";

/* -------------------------------------------------------------------------- */
/* 1. Protocol & Banking Enums (Zero Fallbacks, Strict Whitelist)             */
/* -------------------------------------------------------------------------- */

/** Canonical BFF/core response statuses. The single source for every status comparison. */
export const CBS_API_STATUS = {
  SUCCESS: "SUCCESS",
  FAIL: "FAIL",
  ERROR: "ERROR",
  RECORD_NOT_FOUND: "RECORD_NOT_FOUND",
  RETRY: "RETRY",
} as const;
export type ApiStatus = (typeof CBS_API_STATUS)[keyof typeof CBS_API_STATUS];
export const apiStatusSchema = z.enum(CBS_API_STATUS);

/** The one success predicate for any API response envelope. */
export function isApiSuccess(response: { readonly status: string }): boolean {
  return response.status === CBS_API_STATUS.SUCCESS;
}

/** The one not-found predicate: the core says so by status or by a 404 code. */
export function isApiNotFound(response: {
  readonly status: string;
  readonly statusCode?: number;
}): boolean {
  return response.status === CBS_API_STATUS.RECORD_NOT_FOUND || response.statusCode === 404;
}

const cbsRecordStatusSchema = z.enum(CBS_RECORD_STATUSES);

/* -------------------------------------------------------------------------- */
/* 2. Maker-Checker Audit Trail Contract                                      */
/* -------------------------------------------------------------------------- */

/**
 * Audit trail directly from DB ledger.
 * Resilient: Safely extracts standard audit stamps even if DB carries extra attributes.
 */
export const auditDataSchema = z.object({
  recStatus: z.union([cbsRecordStatusSchema, z.literal("")]).optional(),
  recCurrNumber: z.number().int().nonnegative().optional(),
  recInputter: z.string().optional(),
  recInputTime: z.string().optional(),
  recAuthorizer: z.string().optional(),
  recAuthTime: z.string().optional(),
  recBranchCode: z.string().optional(),
});

export type AuditData = z.infer<typeof auditDataSchema>;

/* -------------------------------------------------------------------------- */
/* 3. Client -> BFF Wire Request (Zero Tolerance: STRICT)                     */
/* -------------------------------------------------------------------------- */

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

/** Highest authorization level a record can need (`0` = no authorization). */
export const MAX_AUTH_LEVEL = 9;

/** A request's `authLevel` and a model's `AUTHLEVEL`: a whole number from 0 to `MAX_AUTH_LEVEL`. */
export const authLevelSchema = z.number().int().min(0).max(MAX_AUTH_LEVEL);

/** The core's `servicePath`. Reserved: it always routes to `CORE_URL`. */
export const DEFAULT_SERVICE = "default";

/** A service name (jar name = DB `servicePath` = `SERVICE_<NAME>_URL`): letters and digits. */
export const SERVICE_NAME_PATTERN = /^[A-Za-z0-9]+$/;

/**
 * Only a pair in `CBS_REQUEST_PAIRS` gets through: a crafted request can't send something the
 * core doesn't serve, or skip the BFF's save rules, rights check and idempotency check.
 */
const enforceAllowedPair = (
  val: { requestType: string; recordFunction?: string },
  ctx: z.RefinementCtx,
) => {
  if (!isAllowedPair(val.requestType, val.recordFunction)) {
    ctx.addIssue({
      code: "custom",
      path: ["recordFunction"],
      message: `Request type ${val.requestType} can't carry record function '${val.recordFunction ?? ""}'`,
    });
  }
};

export const cbsWirePayloadSchema = z
  .object({
    idempotencyKey: z.uuid("Idempotency key must be a valid UUID").optional(),
    requestType: z.string().trim().toUpperCase(),
    controlName: z.string().optional(),
    recordFunction: z.string().trim().toUpperCase().optional(),
    recordId: z.string().optional(),
    authLevel: authLevelSchema.optional(),
    servicePath: z
      .string()
      .trim()
      .refine(
        (v) => v === "" || SERVICE_NAME_PATTERN.test(v),
        "Service path must be a service name",
      )
      .optional(),
    data: z.record(z.string(), z.unknown()).optional(),
  })
  .strict()
  .superRefine(enforceAllowedPair)
  .superRefine(enforceMutationIdempotency);

export type CbsWirePayload = z.infer<typeof cbsWirePayloadSchema>;

/* -------------------------------------------------------------------------- */
/* 5. Server Envelope Contract (BFF Proxy -> Core Dispatcher)                 */
/* -------------------------------------------------------------------------- */

/**
 * The envelope `/api/proxy` builds (`buildCoreEnvelope`) from a payload that already passed
 * `cbsWirePayloadSchema`, so it is never parsed: the schema only gives the type.
 */
const coreEnvelopeSchema = z.object({
  idempotencyKey: z.string().optional(),
  channel: z.string(),
  requestType: z.string(),
  controlName: z.string().default(""),
  recordFunction: z.string().default(""),
  recordId: z.string().default(""),
  branchCode: z.string(),
  authLevel: z.number(),
  userId: z.string(),
  clientIp: z.string().optional(),
  dateTime: z.string().optional(),
  servicePath: z.string().default(DEFAULT_SERVICE),
  data: z.record(z.string(), z.unknown()).default({}),
});
export type CoreEnvelope = z.infer<typeof coreEnvelopeSchema>;

/* -------------------------------------------------------------------------- */
/* 5b. REST Core Reply (Core -> BFF)                                          */
/* -------------------------------------------------------------------------- */

/**
 * The reply envelope of the REST core and of every microservice. Optional keys are `.nullish()`:
 * the core sends some as `null` and leaves others out (`errors` on login, `ID` and `Q` replies).
 * Keys the core adds beyond these are dropped.
 */
export const coreReplySchema = z.object({
  status: z.string(),
  statusCode: z.number().int(),
  idempotencyKey: z.string().nullish(),
  message: z.string().nullish(),
  data: z.unknown().nullish(),
  errors: z.array(z.string()).nullish(),
  timestamp: z.string(),
});
export type CoreReply = z.infer<typeof coreReplySchema>;

/** Raw audit block as the core sends it: may be missing, `null`, `{}` or hold `null` fields. */
const coreAuditSchema = z.record(z.string(), z.unknown()).nullish();

/** `data` of a one-record reply: the fields under `record`, audit data optional. */
export const coreRecordDataSchema = z.object({
  recordId: z.string(),
  record: z.record(z.string(), z.unknown()),
  auditData: coreAuditSchema,
});
export type CoreRecordData = z.infer<typeof coreRecordDataSchema>;

/** `data` of a `GET` + `L` (`RECORDS`) or `GET` + `Q` reply. */
export const coreRecordListDataSchema = z.object({
  records: z.array(coreRecordDataSchema),
});

/** `data` of a `GET` + `L` (`IDS`) reply. */
export const coreRecordIdsDataSchema = z.object({
  recordIds: z.array(z.string()),
});

/* -------------------------------------------------------------------------- */
/* 6. Universal Core -> BFF -> Client API Response Envelope                  */
/* -------------------------------------------------------------------------- */

/** @internal Exported only for scripts/verify. */
export const apiResponseSchema = z.object({
  status: apiStatusSchema,
  statusCode: z.number().int(),
  idempotencyKey: z.string().optional(),
  message: z.string().optional(),
  data: z.unknown().optional(),
  errors: z.array(z.string()).readonly().optional(),
  fieldErrors: z.record(z.string(), z.array(z.string()).readonly()).readonly().optional(),
  timestamp: z.string(),
});

type InferredApiResponse = z.infer<typeof apiResponseSchema>;

export type ApiResponse<T = unknown> = Omit<InferredApiResponse, "data"> & {
  readonly data?: T;
};
