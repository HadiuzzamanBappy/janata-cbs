import {
  FOUR_EYES_REASON,
  isAuthorizeRequest,
  isRecordMaker,
  isReverseRequest,
} from "@/lib/cbs-access";
import { extractModelConfigRecord, extractRecordInputter } from "@/lib/data-parsers";
import {
  type ApiResponse,
  DEFAULT_SERVICE,
  type GrpcEnvelope,
  isApiNotFound,
  isApiSuccess,
  type ModelConfigRecord,
  savedModelIssues,
} from "@/lib/data-schemas";
import { CbsControlTable, CbsRecordFunction, CbsRequestType } from "@/types";

/** A refused request: the HTTP status, the message, and every issue found. */
export interface GuardRefusal {
  readonly status: number;
  readonly message: string;
  readonly details?: string[];
}

/** Reads one stored record through the proxy's dispatch, decoded and never cached. */
export type StoredRecordLoader = (envelope: GrpcEnvelope) => Promise<ApiResponse>;

/** Authorize, Delete and Reverse act on the stored record and carry no definition. */
const NO_DEFINITION_FUNCTIONS: ReadonlySet<string> = new Set([
  CbsRecordFunction.AUTHORIZE,
  CbsRecordFunction.DELETE,
  CbsRecordFunction.REVERSE,
]);

export function actsOnStoredRecord(recordFunction?: string | null): boolean {
  return NO_DEFINITION_FUNCTIONS.has((recordFunction ?? "").trim().toUpperCase());
}

const isModelConfig = (request: GrpcEnvelope): boolean =>
  request.controlName.trim().toUpperCase() === CbsControlTable.MODEL_CONFIG;

/**
 * The same record, read with `recordFunction` (no key, no data): as `GMC` on MODEL.CONFIG, whose
 * models the core reads only under that verb, and as `GET` everywhere else.
 */
const readOf = (request: GrpcEnvelope, recordFunction: CbsRecordFunction): GrpcEnvelope => ({
  ...request,
  requestType: isModelConfig(request) ? CbsRequestType.GMC : CbsRequestType.GET,
  recordFunction,
  idempotencyKey: undefined,
  data: {},
});

/**
 * Four-Eyes, enforced here and not only in the screen: an authorize, and a reverse (a reversal of
 * a live record or a reject of a pending one), is refused when the session user is the record's
 * maker. An authorize reads the pending copy; a reverse reads the pending copy, then the live one,
 * since `REV` doesn't say which it acts on. It fails closed: when the record can't be read, or
 * names no maker, nobody can authorize or reverse it.
 */
export async function verifyFourEyes(
  request: GrpcEnvelope,
  load: StoredRecordLoader,
): Promise<GuardRefusal | null> {
  const isReverse = isReverseRequest(request.requestType, request.recordFunction);
  if (!isReverse && !isAuthorizeRequest(request.requestType, request.recordFunction)) return null;
  const verb = isReverse ? "reverse" : "authorize";

  let res = await load(readOf(request, CbsRecordFunction.AUTHORIZE));
  if (isReverse && isApiNotFound(res)) res = await load(readOf(request, CbsRecordFunction.SEE));
  if (!isApiSuccess(res) || !res.data) {
    return {
      status: isApiNotFound(res) ? 404 : 503,
      message: `Cannot ${verb} #${request.recordId}: the record could not be loaded to check its maker.`,
    };
  }
  const inputter = extractRecordInputter(res.data);
  if (!inputter) {
    return {
      status: 409,
      message: `Cannot ${verb} #${request.recordId}: the record names no maker.`,
    };
  }
  if (isRecordMaker(request.userId, inputter)) {
    return { status: 403, message: FOUR_EYES_REASON };
  }
  return null;
}

/**
 * A save to MODEL.CONFIG must keep the live model's table and saved columns (`savedModelIssues`).
 * A model the core doesn't have yet is new and has nothing to keep; any other read failure
 * refuses the save, because the rules couldn't be checked.
 */
export async function verifySavedModel(
  request: GrpcEnvelope,
  load: StoredRecordLoader,
): Promise<GuardRefusal | null> {
  const isModelSave =
    request.requestType === CbsRequestType.SMC ||
    (request.requestType === CbsRequestType.PUT && isModelConfig(request));
  if (!isModelSave || actsOnStoredRecord(request.recordFunction)) return null;

  // Always the live model on the core, whatever control or service the save names
  const res = await load({
    ...readOf({ ...request, controlName: CbsControlTable.MODEL_CONFIG }, CbsRecordFunction.SEE),
    servicePath: DEFAULT_SERVICE,
  });
  if (!isApiSuccess(res)) {
    if (isApiNotFound(res)) return null;
    return {
      status: 503,
      message: `Cannot save #${request.recordId}: the saved model could not be loaded to check its columns.`,
    };
  }
  const saved = extractModelConfigRecord(res.data) as ModelConfigRecord | null;
  if (!saved?.TABLENAME) return null;

  const issues = savedModelIssues(request.data as ModelConfigRecord, saved);
  if (issues.length === 0) return null;
  return {
    status: 409,
    message: issues[0].message,
    details: issues.map((i) => i.message),
  };
}

/** Audit keys a record carries; the core reads its own names as well as the client's. */
const AUDIT_BLOCK_KEYS = ["auditData", "auditFields"] as const;

/** The only audit field a client may send: the version it edited, for the core's concurrency check. */
const CLIENT_AUDIT_FIELDS: ReadonlySet<string> = new Set(["recCurrNumber"]);

/**
 * The record a mutation forwards, without the audit fields the core stamps itself: maker,
 * authorizer, their times, status and branch come from the session and the core, never from the
 * browser. Otherwise a maker could name someone else as inputter and pass Four-Eyes on their own
 * record. Only `recCurrNumber` is kept, under `auditData`. The block is always sent, empty for a
 * new record: the core reads `auditData` on every save and fails (500) when it is missing.
 */
export function withoutClientAudit(
  data: Record<string, unknown> | undefined,
): Record<string, unknown> {
  const clean: Record<string, unknown> = { ...data };
  const kept: Record<string, unknown> = {};
  for (const key of AUDIT_BLOCK_KEYS) {
    const block = clean[key];
    delete clean[key];
    if (!block || typeof block !== "object" || Array.isArray(block)) continue;
    for (const [field, value] of Object.entries(block)) {
      if (CLIENT_AUDIT_FIELDS.has(field)) kept[field] = value;
    }
  }
  clean.auditData = kept;
  return clean;
}
