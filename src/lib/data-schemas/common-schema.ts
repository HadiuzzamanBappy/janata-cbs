/**
 * The shared request and reply contracts, in the order a request travels: reply statuses and the
 * building blocks, the browser's request to `/api/proxy` (strict), the envelope sent to the core,
 * the core's reply (lenient), the records inside it with their audit stamps, and the reply
 * `/api/proxy` sends the browser.
 */

import { z } from "zod";
import { CBS_RECORD_STATUSES, isAllowedPair, isCbsMutationRequest } from "@/types";

/** The status of every reply, from the core and from `/api/proxy`. */
export const CBS_API_STATUS = {
  SUCCESS: "SUCCESS",
  FAIL: "FAIL",
  ERROR: "ERROR",
  RECORD_NOT_FOUND: "RECORD_NOT_FOUND",
} as const;
export type ApiStatus = (typeof CBS_API_STATUS)[keyof typeof CBS_API_STATUS];
export const apiStatusSchema = z.enum(CBS_API_STATUS);

/** Whether a reply succeeded. */
export function isApiSuccess(response: { readonly status: string }): boolean {
  return response.status === CBS_API_STATUS.SUCCESS;
}

/** Whether the record doesn't exist: the core says so by status or by a 404 code. */
export function isApiNotFound(response: {
  readonly status: string;
  readonly statusCode?: number;
}): boolean {
  return response.status === CBS_API_STATUS.RECORD_NOT_FOUND || response.statusCode === 404;
}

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

/**
 * The reply envelope of the REST core and of every microservice. Optional keys may be `null` or
 * missing: the core sends some as `null` and leaves others out (`errors` on login, `ID` and `Q`
 * replies). Keys the core adds beyond these are dropped.
 */
export const coreReplySchema = z.object({
  status: z.string(),
  statusCode: z.number().int(),
  idempotencyKey: z.string().nullish(),
  message: z.string().nullish(),
  data: z.unknown().optional(),
  errors: z.array(z.string()).nullish(),
  timestamp: z.string(),
});
export type CoreReply = z.infer<typeof coreReplySchema>;

/**
 * `data` of a one-record reply: the fields under `record`. The audit block is taken as it comes
 * (missing, `null`, `{}`, `null` fields); `flattenCoreData` cleans it in one place.
 */
export const coreRecordDataSchema = z.object({
  recordId: z.string(),
  record: z.record(z.string(), z.unknown()),
  auditData: z.unknown().optional(),
});
export type CoreRecordData = z.infer<typeof coreRecordDataSchema>;

/**
 * The audit stamps on a record: status, revision, inputter, authorizer and branch. All optional
 * (a new record has none); extra keys are dropped. It types an audit block already cleaned of
 * `null` and `""` fields (`flattenCoreData`), never the core's raw block.
 */
export const auditDataSchema = z.object({
  recStatus: z.enum(CBS_RECORD_STATUSES).optional(),
  recCurrNumber: z.number().int().nonnegative().optional(),
  recInputter: z.string().optional(),
  recInputTime: z.string().optional(),
  recAuthorizer: z.string().optional(),
  recAuthTime: z.string().optional(),
  recBranchCode: z.string().optional(),
});
export type AuditData = z.infer<typeof auditDataSchema>;

/** `data` of a `GET` + `L` (`RECORDS`) or `GET` + `Q` reply. */
export const coreRecordListDataSchema = z.object({
  records: z.array(coreRecordDataSchema),
});

/** `data` of a `GET` + `L` (`IDS`) reply. */
export const coreRecordIdsDataSchema = z.object({
  recordIds: z.array(z.string()),
});

/**
 * The reply `/api/proxy` sends the browser: the core's reply, cleaned up, with a known status, or
 * one the proxy builds itself (`apiSuccess`, `apiFail`).
 */
export interface ApiResponse<T = unknown> {
  status: ApiStatus;
  statusCode: number;
  idempotencyKey?: string;
  message?: string;
  readonly data?: T;
  errors?: readonly string[];
  timestamp: string;
}
