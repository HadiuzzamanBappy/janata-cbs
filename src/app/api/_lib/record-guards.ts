import {
  FOUR_EYES_REASON,
  isAuthorizeRequest,
  isRecordMaker,
  isReverseRequest,
} from "@/lib/cbs-access";
import { extractRecordInputter, parseModelConfigRecord } from "@/lib/data-parsers";
import {
  type CoreEnvelope,
  type CoreReply,
  DEFAULT_SERVICE,
  isRecordMissing,
  isReplyDone,
  type ModelConfigRecord,
  savedModelIssues,
} from "@/lib/data-schemas";
import {
  CbsControlTable,
  type CbsOpenFunction,
  CbsRecordFunction,
  CbsRequestType,
  CoreStatus,
} from "@/types";
import { failedReadStatus } from "./response";

/** A refused request: the core's code for it, the message, and every issue found. */
export interface GuardRefusal {
  readonly status: CoreStatus;
  readonly message: string;
  readonly details?: string[];
}

/** Reads one stored record through the proxy's dispatch, decoded and never cached. */
export type StoredRecordLoader = (envelope: CoreEnvelope) => Promise<CoreReply>;

/** Authorize, Delete and Reverse act on the stored record and carry no definition. */
const NO_DEFINITION_FUNCTIONS: ReadonlySet<string> = new Set([
  CbsRecordFunction.AUTHORIZE,
  CbsRecordFunction.DELETE,
  CbsRecordFunction.REVERSE,
]);

export function actsOnStoredRecord(recordFunction?: string | null): boolean {
  return NO_DEFINITION_FUNCTIONS.has((recordFunction ?? "").trim().toUpperCase());
}

const isModelConfig = (request: CoreEnvelope): boolean =>
  request.controlName.trim().toUpperCase() === CbsControlTable.MODEL_DEFINITION;

/**
 * The same record, read with `GET` + a function (no key, no data): the copy the core returns
 * for that function (`S` the copy to view, `A` the copy to authorize, `R` the copy to reverse).
 */
const readOf = (request: CoreEnvelope, recordFunction: CbsOpenFunction): CoreEnvelope => ({
  ...request,
  requestType: CbsRequestType.GET,
  recordFunction,
  idempotencyKey: undefined,
  data: {},
});

/** A save of the whole record: `PUT` + `N` / `U` / `M`. */
export const SAVE_FUNCTIONS: ReadonlySet<string> = new Set([
  CbsRecordFunction.INSERT_ONLY,
  CbsRecordFunction.UPDATE,
  CbsRecordFunction.UPSERT,
]);

/**
 * Four-Eyes, enforced here and not only in the screen: an authorize (`PUT` + `A`), and a reverse
 * (`REV` + `R`: a reversal of a live record or a reject of a pending one), is refused when the
 * session user is the record's maker. One read with the action's own function (`GET` + `A`, or
 * `GET` + `R`) returns the copy the action works on; whether the action is allowed on that copy
 * is the core's answer. It fails closed: when the record can't be read (`failedReadStatus`), or
 * names no maker, nobody can authorize or reverse it; the maker is refused with `FOURZ22`.
 */
export async function verifyFourEyes(
  request: CoreEnvelope,
  load: StoredRecordLoader,
): Promise<GuardRefusal | null> {
  const isReverse = isReverseRequest(request.requestType, request.recordFunction);
  if (!isReverse && !isAuthorizeRequest(request.requestType, request.recordFunction)) return null;
  const verb = isReverse ? "reverse" : "authorize";

  const res = await load(
    readOf(request, isReverse ? CbsRecordFunction.REVERSE : CbsRecordFunction.AUTHORIZE),
  );
  if (!isReplyDone(res) || !res.data) {
    return {
      status: failedReadStatus(res),
      message: `Cannot ${verb} #${request.recordId}: the record could not be loaded to check its maker.`,
    };
  }
  const inputter = extractRecordInputter(res.data);
  if (!inputter) {
    return {
      status: CoreStatus.FOURZ22,
      message: `Cannot ${verb} #${request.recordId}: the record names no maker.`,
    };
  }
  if (isRecordMaker(request.userId, inputter)) {
    return { status: CoreStatus.FOURZ22, message: FOUR_EYES_REASON };
  }
  return null;
}

/**
 * A save (`PUT` + `N` / `U` / `M`) to MODEL.DEFINITION must keep the saved model's table and columns
 * (`savedModelIssues`), read with `GET` + `S`. A hold is not checked: it parks work in progress.
 * A model the core doesn't have yet (`isRecordMissing`) is new and has nothing to keep; a read
 * failure or a saved model that fails its schema refuses the save, because the rules couldn't be
 * checked. A save that drops a saved table or column is `FOURZ37` (invalid data).
 */
export async function verifySavedModel(
  request: CoreEnvelope,
  load: StoredRecordLoader,
): Promise<GuardRefusal | null> {
  const isModelSave =
    request.requestType === CbsRequestType.PUT &&
    SAVE_FUNCTIONS.has(request.recordFunction) &&
    isModelConfig(request);
  if (!isModelSave) return null;

  // Always the saved model on the core (`GET` + `S`), whatever service the save names
  const res = await load({
    ...readOf({ ...request, controlName: CbsControlTable.MODEL_DEFINITION }, CbsRecordFunction.SEE),
    servicePath: DEFAULT_SERVICE,
  });
  if (isRecordMissing(res)) return null;
  if (!isReplyDone(res)) {
    return {
      status: failedReadStatus(res),
      message: `Cannot save #${request.recordId}: the saved model could not be loaded to check its columns.`,
    };
  }
  const saved = parseModelConfigRecord(res.data);
  if (!saved) {
    return {
      status: CoreStatus.FIVEZ0,
      message: `Cannot save #${request.recordId}: the saved model fails its schema, so its columns can't be checked.`,
    };
  }

  const issues = savedModelIssues(request.data as ModelConfigRecord, saved);
  if (issues.length === 0) return null;
  return {
    status: CoreStatus.FOURZ37,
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
