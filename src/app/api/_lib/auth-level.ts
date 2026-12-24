import { logger } from "@/lib/core-logger";
import { isPendingCopy, readReplyRecord } from "@/lib/data-parsers";
import {
  type CoreReply,
  type CoreRequest,
  DEFAULT_SERVICE,
  formAuthLevelSchema,
  MAX_AUTH_LEVEL,
} from "@/lib/data-schemas";
import {
  CbsControlTable,
  CbsRecordFunction,
  CbsRequestType,
  CoreStatus,
  isCbsMutationRequest,
} from "@/types";
import type { GuardRefusal } from "./record-guards";
import { failedReadStatus } from "./response";

export type AuthLevelResolution =
  | { readonly ok: true; readonly request: CoreRequest }
  | { readonly ok: false; readonly refusal: GuardRefusal };

const levelLogger = logger.withContext("AUTH_LEVEL");

/**
 * The authorization level a write carries. A zero-auth write (`authLevel` 0, a trailing-comma
 * screen) keeps its 0. A write from an operational form gets the form's own level (`authNumber`),
 * read here from the saved form, never from the browser. Any other write carries none, and the core
 * uses the model's `AUTHLEVEL`.
 *
 * The core applies the lower of the level sent and the model's, so sending none is always the
 * strictest: a form with no level, or a form that is itself waiting for approval, sends none. The
 * form must belong to the table written (`CUSTOMER,KYC` to `CUSTOMER`), and a form that can't be
 * read, or whose stored level isn't 1 to `MAX_AUTH_LEVEL`, refuses the write.
 */
export async function resolveAuthLevel(
  request: CoreRequest,
  formName: string | undefined,
  load: (request: CoreRequest) => Promise<CoreReply>,
): Promise<AuthLevelResolution> {
  const { idempotencyKey: _key, ...context } = request.context;
  if (!formName || context.authLevel === 0 || !isCbsMutationRequest(context.requestType)) {
    return { ok: true, request };
  }
  const refuse = (status: CoreStatus, message: string): AuthLevelResolution => ({
    ok: false,
    refusal: { status, message },
  });

  if (formName.split(",")[0].trim() !== context.controlName) {
    return refuse(CoreStatus.FOURZ0, `Form "${formName}" is not a form of ${context.controlName}`);
  }

  const res = await load({
    context: {
      ...context,
      servicePath: DEFAULT_SERVICE,
      requestType: CbsRequestType.GET,
      controlName: CbsControlTable.FORM_CONFIG,
      recordFunction: CbsRecordFunction.SEE,
    },
    data: { recordId: formName },
  });
  const form = readReplyRecord(res);
  if (!form) {
    return refuse(
      failedReadStatus(res),
      `Form "${formName}" could not be loaded to read its authorization level.`,
    );
  }
  if (isPendingCopy(form)) {
    levelLogger.warn(`Form "${formName}" is not authorized: the model's own level applies`);
    return { ok: true, request };
  }

  const stored = form.record.authNumber;
  if (stored === undefined || stored === null || stored === "") return { ok: true, request };
  const level = formAuthLevelSchema.safeParse(typeof stored === "string" ? Number(stored) : stored);
  if (!level.success) {
    return refuse(
      CoreStatus.FOURZ37,
      `Form "${formName}" has an invalid authorization level. Set 1 to ${MAX_AUTH_LEVEL} in Form Design (FC), or clear it to use the model's.`,
    );
  }
  return {
    ok: true,
    request: { ...request, context: { ...request.context, authLevel: level.data } },
  };
}
