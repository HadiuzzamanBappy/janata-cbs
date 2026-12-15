import { type NextRequest, NextResponse } from "next/server";
import type { ZodType } from "zod";
import { verifyUserRecordAccess, verifyZeroAuthAccess } from "@/lib/cbs-access";
import { logger } from "@/lib/core-logger";
import { normalizeAuditTimes } from "@/lib/core-utils";
import { parseInquiryRecords, toStoredFormConfig } from "@/lib/data-parsers";
import {
  type ApiResponse,
  type CbsWirePayload,
  type CoreEnvelope,
  cbsWirePayloadSchema,
  formConfigRecordSchema,
  formConfigSaveSchema,
  type InquiryResult,
  inquiryConfigRecordSchema,
  inquiryConfigSaveSchema,
  isApiSuccess,
  menuTreeRecordSchema,
  menuTreeSaveSchema,
  modelConfigRecordSchema,
  modelConfigSaveSchema,
} from "@/lib/data-schemas";
import { dispatch } from "@/lib/infra-core";
import {
  autoInvalidateOnMutation,
  destroySession,
  getOrSet,
  getSession,
  isCacheableReply,
  resolveCacheDescriptor,
} from "@/lib/infra-redis";
import { CbsControlTable, CbsRecordFunction, CbsRequestType, isCbsMutationRequest } from "@/types";
import { buildCoreEnvelope } from "../_lib/envelope";
import { resolveInquiryEnvelope } from "../_lib/inquiry";
import {
  actsOnStoredRecord,
  SAVE_FUNCTIONS,
  type StoredRecordLoader,
  verifyFourEyes,
  verifySavedModel,
  withoutClientAudit,
} from "../_lib/record-guards";
import { apiError, apiFail, failureHttpStatus, getClientIp, parseJsonBody } from "../_lib/response";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const proxyLogger = logger.withContext("PROXY_API");

/** A form is checked in its in-memory shape (`sections`), then forwarded in its stored one (`elements`). */
const formConfigSave = formConfigSaveSchema.transform(toStoredFormConfig);
const formConfigHold = formConfigRecordSchema.transform(toStoredFormConfig);

/**
 * Config saves whose `data` is checked here too, so a direct API call can't skip the screen's
 * rules: a save (`PUT` + `N` / `U` / `M`) gets the save schema of its control.
 */
const SAVE_SCHEMAS: Readonly<Partial<Record<string, ZodType>>> = {
  [CbsControlTable.MODEL_DEFINITION]: modelConfigSaveSchema,
  [CbsControlTable.FORM_CONFIG]: formConfigSave,
  [CbsControlTable.INQUIRY_CONFIG]: inquiryConfigSaveSchema,
  [CbsControlTable.MENU_TREE]: menuTreeSaveSchema,
};

/**
 * A hold (`PUT` + `H`) parks work in progress, so it gets the lenient read schema: no save rules,
 * but the draft must be readable and unknown keys are stripped.
 */
const HOLD_SCHEMAS: Readonly<Partial<Record<string, ZodType>>> = {
  [CbsControlTable.MODEL_DEFINITION]: modelConfigRecordSchema,
  [CbsControlTable.FORM_CONFIG]: formConfigHold,
  [CbsControlTable.INQUIRY_CONFIG]: inquiryConfigRecordSchema,
  [CbsControlTable.MENU_TREE]: menuTreeRecordSchema,
};

/** The schema a save or hold's `data` must pass; nothing for any other request. */
function saveDataSchemaFor(body: CbsWirePayload): ZodType | undefined {
  if (body.requestType !== CbsRequestType.PUT) return;
  const control = (body.controlName ?? "").trim().toUpperCase();
  if (body.recordFunction === CbsRecordFunction.HOLD) return HOLD_SCHEMAS[control];
  if (SAVE_FUNCTIONS.has(body.recordFunction ?? "")) return SAVE_SCHEMAS[control];
}

/** An inquiry search: `GET` + `Q`. */
const isInquirySearch = (envelope: CoreEnvelope): boolean =>
  envelope.requestType === CbsRequestType.GET &&
  envelope.recordFunction === CbsRecordFunction.QUERY;

/**
 * Single decode point for core payloads, which the transport already returns flat. An inquiry
 * search (`GET` + `Q`) becomes an `InquiryResult`: the page's rows, and `hasMore`
 * when a full page came back (the core sends no total). Cached entries hold the decoded form,
 * so cache hits skip this step.
 */
function decodeResponse(target: CoreEnvelope, res: ApiResponse): ApiResponse {
  if (!isApiSuccess(res)) return res;
  // Dates are ISO inside the system: audit timestamps are converted once, here
  const decoded = res.data ? normalizeAuditTimes(res.data) : undefined;
  if (!isInquirySearch(target)) return decoded === undefined ? res : { ...res, data: decoded };
  const rows = parseInquiryRecords(decoded);
  const perPage = typeof target.data.perPage === "number" ? target.data.perPage : 0;
  const result: InquiryResult = {
    rows,
    hasMore: perPage > 0 && rows.length >= perPage,
  };
  return { ...res, data: result };
}

export async function POST(req: NextRequest): Promise<NextResponse<ApiResponse>> {
  try {
    const session = await getSession();
    if (!session?.currUser) {
      return apiFail("User session expired or unauthorized", 401);
    }
    if (session.currUser.initLogin) {
      return apiFail("Password change required before accessing CBS core.", 403);
    }
    if (!session.currUser.branchCode) {
      return apiFail("No active branch assigned to user session.", 403);
    }

    const parsed = await parseJsonBody(req, cbsWirePayloadSchema, "Invalid proxy request payload");
    if (!parsed.ok) return parsed.response;

    const { token, currUser } = session;
    const body = parsed.data;

    // 1. Domain Access Verification Gate (RIDASHL, plus 'A' for a zero-auth mutation)
    const accessViolation =
      verifyUserRecordAccess(currUser, body.requestType, body.recordFunction) ??
      verifyZeroAuthAccess(currUser, body.requestType, body.authLevel);
    if (accessViolation) {
      proxyLogger.warn(`Access Denied: ${accessViolation.message}`, {
        controlName: body.controlName,
        recordId: body.recordId,
        userId: currUser.userId,
      });
      return apiFail(accessViolation.message, 403, [
        accessViolation.funcCode
          ? `User ${currUser.userId} lacks capability '${accessViolation.funcCode}'`
          : accessViolation.message,
      ]);
    }

    // 2. Config save rules (the same schema the designer screen checks before sending; a hold
    // gets the lenient read schema)
    const dataCheck = saveDataSchemaFor(body)?.safeParse(body.data);
    if (dataCheck && !dataCheck.success) {
      return apiFail(
        dataCheck.error.issues[0]?.message || "Invalid configuration record",
        400,
        dataCheck.error.issues.map((i) => i.message),
      );
    }

    // 3. Canonical CoreEnvelope Assembly (branch and user come from the session). A checked
    // config save forwards the parsed record, so keys the schema strips never reach the core;
    // Authorize, Delete and Reverse forward no data at all, so a crafted call can't slip an
    // unchecked record through them. A mutation never forwards the audit fields the core
    // stamps (maker, authorizer, status), only the version it edited.
    const checkedData = dataCheck ? (dataCheck.data as Record<string, unknown>) : body.data;
    const requested = buildCoreEnvelope(
      session,
      {
        ...body,
        data: actsOnStoredRecord(body.recordFunction)
          ? undefined
          : isCbsMutationRequest(body.requestType)
            ? withoutClientAudit(checkedData)
            : checkedData,
      },
      getClientIp(req),
    );

    // 4. Dispatch with Read-Through Redis Caching (responses are decoded exactly once)
    try {
      const dispatchFresh: StoredRecordLoader = async (target) =>
        decodeResponse(target, await dispatch(target, token));
      // One dispatch per miss: concurrent callers share its result; failures and pending copies
      // are never cached.
      const dispatchCached = (target: CoreEnvelope): Promise<ApiResponse> => {
        const cacheDesc = resolveCacheDescriptor(target);
        return cacheDesc
          ? getOrSet(cacheDesc.key, () => dispatchFresh(target), cacheDesc.ttl, isCacheableReply)
          : dispatchFresh(target);
      };

      // Rules checked against the stored record, read fresh: Four-Eyes on every authorize and reverse, and
      // the saved table and columns on a MODEL.DEFINITION save
      const refusal =
        (await verifyFourEyes(requested, dispatchFresh)) ??
        (await verifySavedModel(requested, dispatchFresh));
      if (refusal) {
        proxyLogger.warn(`Request refused: ${refusal.message}`, {
          requestType: requested.requestType,
          controlName: requested.controlName,
          recordId: requested.recordId,
          userId: currUser.userId,
        });
        return apiFail(refusal.message, refusal.status, refusal.details);
      }

      // An inquiry runs only as its saved definition says (controller, fixed selection, branch)
      let envelope = requested;
      if (isInquirySearch(requested)) {
        const resolved = await resolveInquiryEnvelope(requested, dispatchCached);
        if (!resolved.ok) {
          proxyLogger.warn(`Inquiry refused: ${resolved.message}`, {
            recordId: requested.recordId,
            userId: currUser.userId,
          });
          return apiFail(resolved.message, resolved.status);
        }
        envelope = resolved.envelope;
      }

      const response = await dispatchCached(envelope);

      if (isApiSuccess(response)) {
        await autoInvalidateOnMutation(envelope);
        return NextResponse.json(response, { status: 200 });
      }

      // The core no longer accepts this session's token (expired, or the core restarted). End the
      // session too, or the login page would send the user straight back here with a dead token.
      if (response.statusCode === 401) {
        await destroySession();
      }

      // Handle Downstream Core Failures
      const fallbackMessage = `CBS host returned ${response.status} (${response.statusCode}) for ${envelope.requestType} on ${envelope.controlName || "default"}`;
      proxyLogger.warn(`Proxy downstream returned non-success (${response.statusCode})`, {
        controlName: envelope.controlName,
        requestType: envelope.requestType,
        message: response.message || fallbackMessage,
      });

      // The body carries the same code as the HTTP status, so the browser reads one code
      const httpStatus = failureHttpStatus(response.statusCode, response.status);
      return NextResponse.json(
        {
          ...response,
          statusCode: httpStatus,
          message: response.message || fallbackMessage,
          errors: response.errors?.length ? response.errors : [fallbackMessage],
        },
        { status: httpStatus },
      );
    } catch (dispatchErr: unknown) {
      proxyLogger.error("CBS Host communication failed", dispatchErr);
      return apiError(dispatchErr, "CBS Host communication failed", 502);
    }
  } catch (err: unknown) {
    proxyLogger.error("Internal Proxy Dispatch Error", err);
    return apiError(err, "Internal Proxy Dispatch Error");
  }
}
