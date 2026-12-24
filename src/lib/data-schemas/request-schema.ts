/**
 * The request contracts, in the order a request travels: the browser's request to `/api/proxy`
 * and the request the proxy sends on to the core. Both are the core's REST body, `{ context, data }`
 * (CORE_CONTRACT §3): the browser sends what it asks for, the proxy adds who asks.
 */

import { z } from "zod";
import {
  CbsAssociation,
  CbsListMode,
  CbsRecordFunction,
  isAllowedPair,
  isCbsMutationRequest,
} from "@/types";
import { SERVICE_NAME_PATTERN } from "./common-schema";
import { inquiryRunDataSchema } from "./inquiry-config-schema";

/** A code or ID as the core reads it: trimmed and upper-cased here, the one place that does it. */
const upperCodeSchema = z.string().trim().toUpperCase();
const recordIdSchema = upperCodeSchema;
const requiredRecordIdSchema = recordIdSchema.min(1, "recordId is required");
const pageNumberSchema = z.number().int().positive();

/** `data` naming one record: `{ recordId }`. */
const recordRefDataSchema = z.strictObject({ recordId: requiredRecordIdSchema });

/** `data` of a save or hold: the whole record under its ID. */
const recordDataSchema = z.strictObject({
  recordId: requiredRecordIdSchema,
  record: z.record(z.string(), z.unknown()),
});

/**
 * The core's `data` for each record function, read strictly, so a request carries only what the
 * core reads for it. The one exception is the inquiry search (`Q`): the browser names the saved
 * inquiry and sends the operator's filters, and the proxy builds the core's search from the saved
 * definition (`resolveInquiryRequest`).
 */
const CORE_DATA_SCHEMAS: Readonly<Record<string, z.ZodType>> = {
  [CbsRecordFunction.SEE]: recordRefDataSchema,
  [CbsRecordFunction.INPUT]: recordRefDataSchema,
  [CbsRecordFunction.VERIFY]: recordRefDataSchema,
  [CbsRecordFunction.AUTHORIZE]: recordRefDataSchema,
  [CbsRecordFunction.DELETE]: recordRefDataSchema,
  [CbsRecordFunction.REVERSE]: recordRefDataSchema,
  /** `""` asks for the next free ID; a typed one is a candidate the core accepts or refuses */
  [CbsRecordFunction.NEW_ID]: z.strictObject({ recordId: recordIdSchema }),
  [CbsRecordFunction.LIST]: z.strictObject({
    queryData: z.strictObject({
      listMode: z.enum([CbsListMode.IDS, CbsListMode.RECORDS]),
      /** Record IDs starting with this; `""` for all */
      idQuery: recordIdSchema,
      perPage: pageNumberSchema,
      curPage: pageNumberSchema,
    }),
  }),
  [CbsRecordFunction.QUERY]: inquiryRunDataSchema,
  [CbsRecordFunction.INSERT_ONLY]: recordDataSchema,
  [CbsRecordFunction.UPDATE]: recordDataSchema,
  [CbsRecordFunction.UPSERT]: recordDataSchema,
  [CbsRecordFunction.HOLD]: recordDataSchema,
};

/**
 * The browser's `context`: what it asks for. Strict, so it can't name a user, branch, channel,
 * time or address: the proxy adds those from the session.
 */
const cbsWireContextSchema = z.strictObject({
  /** Missing only on an inquiry search (`GET` + `Q`): the proxy takes the saved inquiry's table. */
  controlName: upperCodeSchema.optional(),
  /** Missing means the core (`DEFAULT_SERVICE`). */
  servicePath: z
    .string()
    .trim()
    .regex(SERVICE_NAME_PATTERN, "Service path must be a service name")
    .optional(),
  requestType: upperCodeSchema,
  recordFunction: upperCodeSchema,
  /** Only `0`, a write from a zero-auth screen; any other level is the form's or the model's own */
  authLevel: z.literal(0).optional(),
  /** On a write from an operational form: its CONFIG.FORM record, whose level the proxy sends */
  formName: upperCodeSchema.min(1).optional(),
  /** On a list (`L`): the records waiting for approval instead of the live ones */
  association: z.literal(CbsAssociation.UNA).optional(),
  /** Writes only (`PUT`, `DEL`, `REV`), where it is required */
  idempotencyKey: z.uuid("Idempotency key must be a valid UUID").optional(),
});

/**
 * The browser's request to `/api/proxy`, checked before anything else: `{ context, data }`, both
 * strict. Only a pair in `CBS_REQUEST_PAIRS` gets through (a crafted request can't send something
 * the core doesn't serve, or skip the save rules, rights check and idempotency check), a write must
 * carry an idempotency key, and `data` must be the core's shape for the record function.
 */
export const cbsWirePayloadSchema = z
  .strictObject({
    context: cbsWireContextSchema,
    data: z.record(z.string(), z.unknown()),
  })
  .superRefine(({ context }, ctx) => {
    if (!isAllowedPair(context.requestType, context.recordFunction)) {
      ctx.addIssue({
        code: "custom",
        path: ["context", "recordFunction"],
        message: `Request type ${context.requestType} can't carry record function '${context.recordFunction}'`,
      });
    }
    if (context.association && context.recordFunction !== CbsRecordFunction.LIST) {
      ctx.addIssue({
        code: "custom",
        path: ["context", "association"],
        message: "Only a list names an association",
      });
    }
    if (isCbsMutationRequest(context.requestType) && !context.idempotencyKey) {
      ctx.addIssue({
        code: "custom",
        path: ["context", "idempotencyKey"],
        message: "UUIDv4 idempotencyKey is required for mutation requests",
      });
    }
  })
  .transform((payload, ctx) => {
    const schema = CORE_DATA_SCHEMAS[payload.context.recordFunction];
    // An unknown function already failed the pair check above
    if (!schema) return payload;
    const data = schema.safeParse(payload.data);
    if (data.success) return { ...payload, data: data.data as Record<string, unknown> };
    for (const issue of data.error.issues) {
      ctx.addIssue({ ...issue, path: ["data", ...issue.path] } as z.core.$ZodRawIssue);
    }
    return z.NEVER;
  });
export type CbsWirePayload = z.infer<typeof cbsWirePayloadSchema>;

/**
 * The `context` of a request to the core: what the browser asked for, with the user, branch,
 * channel, time and address the proxy adds from the session and config (`buildCoreRequest`).
 */
export interface CoreContext {
  /** `""` only on an inquiry search until the proxy fills in the saved inquiry's table */
  readonly controlName: string;
  readonly servicePath: string;
  readonly requestType: string;
  readonly recordFunction: string;
  readonly userId: string;
  readonly branchCode: string;
  /** `0` (zero-auth) or the form's level (`resolveAuthLevel`); missing = the model's own level */
  readonly authLevel?: number;
  /** Which copy to read; missing = the core's own order (`askCore` names it for one record) */
  readonly association?: CbsAssociation;
  readonly channel: string;
  readonly dateTime: string;
  readonly ip: string;
  /** Writes only (`PUT`, `DEL`, `REV`) */
  readonly idempotencyKey?: string;
}

/** A request to the core or a microservice, posted as it is to `{base URL}/transaction`. */
export interface CoreRequest {
  readonly context: CoreContext;
  readonly data: Record<string, unknown>;
}

/** The record a request names (`data.recordId`); `""` for a list, a search or a new ID. */
export function requestRecordId(request: { readonly data: Record<string, unknown> }): string {
  return typeof request.data.recordId === "string" ? request.data.recordId : "";
}
