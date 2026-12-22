import type { NextRequest, NextResponse } from "next/server";
import type { ZodType } from "zod";
import { verifyUserRecordAccess, verifyZeroAuthAccess } from "@/lib/cbs-access";
import { logger } from "@/lib/core-logger";
import { normalizeAuditTimes } from "@/lib/core-utils";
import { parseInquiryRecords, toStoredFormConfig } from "@/lib/data-parsers";
import {
  type CbsWirePayload,
  type CoreEnvelope,
  type CoreReply,
  cbsWirePayloadSchema,
  formConfigRecordSchema,
  formConfigSaveSchema,
  type InquiryResult,
  inquiryConfigRecordSchema,
  inquiryConfigSaveSchema,
  isReplyDone,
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
import {
  CbsControlTable,
  CbsRecordFunction,
  CbsRequestType,
  CoreOutcome,
  CoreStatus,
  coreOutcome,
  isCbsMutationRequest,
} from "@/types";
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
import { failedReply, getClientIp, parseJsonBody, sendReply } from "../_lib/response";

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
function decodeResponse(target: CoreEnvelope, res: CoreReply): CoreReply {
  if (!isReplyDone(res)) return res;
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

/**
 * Every answer leaves through here. When the session has ended (`SESSION_ENDED`: the core refused
 * its token, here or on a read a guard made) the session ends too, or the login page would send
 * the operator straight back with a dead token.
 */
async function answer(reply: CoreReply): Promise<NextResponse<CoreReply>> {
  if (coreOutcome(reply.statusCode) === CoreOutcome.SESSION_ENDED) await destroySession();
  return sendReply(reply);
}

/** A refusal the proxy decides itself, under the core's code for it. */
const refuse = (status: CoreStatus, message: string, details?: readonly string[]) =>
  answer(failedReply(status, message, details));

export async function POST(req: NextRequest): Promise<NextResponse<CoreReply>> {
  try {
    const session = await getSession();
    if (!session?.currUser) {
      return refuse(CoreStatus.FOURZ3, "User session expired or unauthorized");
    }
    if (session.currUser.initLogin) {
      return refuse(CoreStatus.FOURZ22, "Password change required before accessing CBS core.");
    }
    if (!session.currUser.branchCode) {
      return refuse(CoreStatus.FOURZ22, "No active branch assigned to user session.");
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
      return refuse(CoreStatus.FOURZ22, accessViolation.message, [
        accessViolation.funcCode
          ? `User ${currUser.userId} lacks capability '${accessViolation.funcCode}'`
          : accessViolation.message,
      ]);
    }

    // 2. Config save rules (the same schema the designer screen checks before sending; a hold
    // gets the lenient read schema)
    const dataCheck = saveDataSchemaFor(body)?.safeParse(body.data);
    if (dataCheck && !dataCheck.success) {
      return refuse(
        CoreStatus.FOURZ37,
        dataCheck.error.issues[0]?.message || "Invalid configuration record",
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
    const dispatchFresh: StoredRecordLoader = async (target) =>
      decodeResponse(target, await dispatch(target, token));
    // One dispatch per miss: concurrent callers share its result; failures and pending copies
    // are never cached.
    const dispatchCached = (target: CoreEnvelope): Promise<CoreReply> => {
      const cacheDesc = resolveCacheDescriptor(target);
      return cacheDesc
        ? getOrSet(cacheDesc.key, () => dispatchFresh(target), cacheDesc.ttl, isCacheableReply)
        : dispatchFresh(target);
    };

    // Rules checked against the stored record, read fresh: Four-Eyes on every authorize and
    // reverse, and the saved table and columns on a MODEL.DEFINITION save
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
      return refuse(refusal.status, refusal.message, refusal.details);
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
        return refuse(resolved.status, resolved.message);
      }
      envelope = resolved.envelope;
    }

    const reply = await dispatchCached(envelope);
    if (isReplyDone(reply)) await autoInvalidateOnMutation(envelope);
    return answer(reply);
  } catch (err: unknown) {
    proxyLogger.error("Internal Proxy Dispatch Error", err);
    return refuse(CoreStatus.FIVEZ0, "The request could not be completed");
  }
}
