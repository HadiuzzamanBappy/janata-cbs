import type { NextRequest, NextResponse } from "next/server";
import type { ZodType } from "zod";
import { verifyUserRecordAccess, verifyZeroAuthAccess } from "@/lib/cbs-access";
import { logger } from "@/lib/core-logger";
import { toStoredFormConfig } from "@/lib/data-parsers";
import {
  type CbsWirePayload,
  type CoreReply,
  type CoreRequest,
  cbsWirePayloadSchema,
  formConfigRecordSchema,
  formConfigSaveSchema,
  inquiryConfigRecordSchema,
  inquiryConfigSaveSchema,
  isReplyDone,
  menuTreeRecordSchema,
  menuTreeSaveSchema,
  modelConfigRecordSchema,
  modelConfigSaveSchema,
  requestRecordId,
} from "@/lib/data-schemas";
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
} from "@/types";
import { askCore } from "../_lib/ask-core";
import { resolveAuthLevel } from "../_lib/auth-level";
import { buildCoreRequest } from "../_lib/core-request";
import { resolveInquiryRequest } from "../_lib/inquiry";
import {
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
 * Config saves whose record (`data.record`) is checked here too, so a direct API call can't skip
 * the screen's rules: a save (`PUT` + `N` / `U` / `M`) gets the save schema of its control.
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

/** The schema a save or hold's record must pass; nothing for any other request. */
function savedRecordSchemaFor({ context }: CbsWirePayload): ZodType | undefined {
  if (context.requestType !== CbsRequestType.PUT) return;
  const control = context.controlName ?? "";
  if (context.recordFunction === CbsRecordFunction.HOLD) return HOLD_SCHEMAS[control];
  if (SAVE_FUNCTIONS.has(context.recordFunction)) return SAVE_SCHEMAS[control];
}

/** An inquiry search: `GET` + `Q`. */
const isInquirySearch = ({ context }: CoreRequest): boolean =>
  context.requestType === CbsRequestType.GET && context.recordFunction === CbsRecordFunction.QUERY;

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
    const { context } = body;
    const recordId = requestRecordId(body);

    // 1. Domain Access Verification Gate (RIDASHL, plus 'A' for a zero-auth mutation)
    const accessViolation =
      verifyUserRecordAccess(currUser, context.requestType, context.recordFunction) ??
      verifyZeroAuthAccess(currUser, context.requestType, context.authLevel);
    if (accessViolation) {
      proxyLogger.warn(`Access Denied: ${accessViolation.message}`, {
        controlName: context.controlName,
        recordId,
        userId: currUser.userId,
      });
      return refuse(CoreStatus.FOURZ22, accessViolation.message, [
        accessViolation.funcCode
          ? `User ${currUser.userId} lacks capability '${accessViolation.funcCode}'`
          : accessViolation.message,
      ]);
    }

    // 2. Config save rules on the record (the same schema the designer screen checks before
    // sending; a hold gets the lenient read schema)
    const record = body.data.record as Record<string, unknown> | undefined;
    const recordCheck = savedRecordSchemaFor(body)?.safeParse(record);
    if (recordCheck && !recordCheck.success) {
      return refuse(
        CoreStatus.FOURZ37,
        recordCheck.error.issues[0]?.message || "Invalid configuration record",
        recordCheck.error.issues.map((i) => i.message),
      );
    }

    // 3. The request for the core: the browser's call, with user, branch, channel, time and
    // address from the session. The wire schema let through only the core's `data` for the
    // function (verify, authorize, delete and reverse carry `{ recordId }` alone, so a crafted call can't
    // slip a record through them). A save or hold forwards its record without `auditData`, which
    // the core stamps itself, and a checked config record as parsed, so keys its schema strips
    // never reach the core.
    const checkedRecord = recordCheck ? (recordCheck.data as Record<string, unknown>) : record;
    const built = buildCoreRequest(
      session,
      {
        context,
        data: checkedRecord
          ? { ...body.data, record: withoutClientAudit(checkedRecord) }
          : body.data,
      },
      getClientIp(req),
    );

    // 4. Dispatch with read-through caching; replies pass on exactly as the core sent them
    const dispatchFresh: StoredRecordLoader = (target) => askCore(target, token);
    // One dispatch per miss: concurrent callers share its result; failures and pending copies
    // are never cached.
    const dispatchCached = (target: CoreRequest): Promise<CoreReply> => {
      const cacheDesc = resolveCacheDescriptor(target);
      return cacheDesc
        ? getOrSet(cacheDesc.key, () => dispatchFresh(target), cacheDesc.ttl, isCacheableReply)
        : dispatchFresh(target);
    };

    // A form's own authorization level, from its saved config
    const leveled = await resolveAuthLevel(built, context.formName, dispatchCached);
    const requested = leveled.ok ? leveled.request : built;

    // Rules checked against the stored record, read fresh: Four-Eyes on every verify, authorize and
    // reverse, and the saved table and columns on a MODEL.DEFINITION save
    const refusal = leveled.ok
      ? ((await verifyFourEyes(requested, dispatchFresh)) ??
        (await verifySavedModel(requested, dispatchFresh)))
      : leveled.refusal;
    if (refusal) {
      proxyLogger.warn(`Request refused: ${refusal.message}`, {
        requestType: context.requestType,
        controlName: context.controlName,
        recordId,
        userId: currUser.userId,
      });
      return refuse(refusal.status, refusal.message, refusal.details);
    }

    // An inquiry runs only as its saved definition says (controller, fixed selection, branch)
    let outgoing = requested;
    if (isInquirySearch(requested)) {
      const resolved = await resolveInquiryRequest(requested, dispatchCached);
      if (!resolved.ok) {
        proxyLogger.warn(`Inquiry refused: ${resolved.message}`, {
          recordId,
          userId: currUser.userId,
        });
        return refuse(resolved.status, resolved.message);
      }
      outgoing = resolved.request;
    }

    const reply = await dispatchCached(outgoing);
    if (isReplyDone(reply)) await autoInvalidateOnMutation(outgoing);
    return answer(reply);
  } catch (err: unknown) {
    proxyLogger.error("Internal Proxy Dispatch Error", err);
    return refuse(CoreStatus.FIVEZ0, "The request could not be completed");
  }
}
