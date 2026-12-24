import {
  FOUR_EYES_REASON,
  isAuthorizeRequest,
  isRecordMaker,
  isReverseRequest,
  isVerifyRequest,
} from "@/lib/cbs-access";
import {
  extractRecordInputter,
  parseModelConfigRecord,
  readCoreRecord,
  readReplyRecord,
} from "@/lib/data-parsers";
import {
  type CoreReply,
  type CoreRequest,
  DEFAULT_SERVICE,
  isRecordMissing,
  isReplyDone,
  type ModelConfigRecord,
  requestRecordId,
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

/** Reads one stored record through the proxy's dispatch, never cached. */
export type StoredRecordLoader = (request: CoreRequest) => Promise<CoreReply>;

/**
 * The same record, read with `GET` + a function (no key, only its ID): the copy for that function
 * (`S` the copy to view, `A` the unauthorized copy, `R` the copy to reverse). `askCore` sends it.
 */
const readOf = (request: CoreRequest, recordFunction: CbsOpenFunction): CoreRequest => {
  const { idempotencyKey: _key, ...context } = request.context;
  return {
    context: { ...context, requestType: CbsRequestType.GET, recordFunction },
    data: { recordId: requestRecordId(request) },
  };
};

/** A save of the whole record: `PUT` + `N` / `U` / `M`. */
export const SAVE_FUNCTIONS: ReadonlySet<string> = new Set([
  CbsRecordFunction.INSERT_ONLY,
  CbsRecordFunction.UPDATE,
  CbsRecordFunction.UPSERT,
]);

/**
 * Four-Eyes, enforced here and not only in the screen: a verify (`PUT` + `V`), an authorize (`PUT` +
 * `A`), and a reverse
 * (`REV` + `R`: a reversal of a live record or a reject of a pending one), is refused when the
 * session user is the record's maker. One read (`GET` + `A` for the first two, `GET` + `R` for a
 * reverse) returns the copy the action works on; whether the action is allowed on that copy
 * is the core's answer. It fails closed: when the record can't be read (`failedReadStatus`), or
 * names no maker, nobody can verify, authorize or reverse it; the maker is refused with `FOURZ22`.
 */
export async function verifyFourEyes(
  request: CoreRequest,
  load: StoredRecordLoader,
): Promise<GuardRefusal | null> {
  const { requestType, recordFunction } = request.context;
  const isReverse = isReverseRequest(requestType, recordFunction);
  const isVerify = isVerifyRequest(requestType, recordFunction);
  if (!isReverse && !isVerify && !isAuthorizeRequest(requestType, recordFunction)) return null;
  const verb = isReverse ? "reverse" : isVerify ? "verify" : "authorize";
  const recordId = requestRecordId(request);

  const res = await load(
    readOf(request, isReverse ? CbsRecordFunction.REVERSE : CbsRecordFunction.AUTHORIZE),
  );
  const stored = readReplyRecord(res);
  if (!stored) {
    return {
      status: failedReadStatus(res),
      message: `Cannot ${verb} #${recordId}: the record could not be loaded to check its maker.`,
    };
  }
  const inputter = extractRecordInputter(stored);
  if (!inputter) {
    return {
      status: CoreStatus.FOURZ22,
      message: `Cannot ${verb} #${recordId}: the record names no maker.`,
    };
  }
  if (isRecordMaker(request.context.userId, inputter)) {
    return { status: CoreStatus.FOURZ22, message: FOUR_EYES_REASON };
  }
  return null;
}

/**
 * A save (`PUT` + `N` / `U` / `M`) to MODEL.DEFINITION must keep the saved model's table and columns
 * (`savedModelIssues`), read with `GET` + `S`. A hold is not checked: it parks work in progress.
 * A model the core doesn't have yet (`isRecordMissing`) is new and has nothing to keep. A new model
 * (`N`) under an ID that is taken is refused here, because the save goes to the core as an upsert
 * (`askCore`); a read
 * failure or a saved model that fails its schema refuses the save, because the rules couldn't be
 * checked. A save that drops a saved table or column is `FOURZ37` (invalid data).
 */
export async function verifySavedModel(
  request: CoreRequest,
  load: StoredRecordLoader,
): Promise<GuardRefusal | null> {
  const { requestType, recordFunction, controlName } = request.context;
  const isModelSave =
    requestType === CbsRequestType.PUT &&
    SAVE_FUNCTIONS.has(recordFunction) &&
    controlName === CbsControlTable.MODEL_DEFINITION;
  if (!isModelSave) return null;
  const recordId = requestRecordId(request);

  // Always the saved model on the core (`GET` + `S`), whatever service the save names
  const read = readOf(request, CbsRecordFunction.SEE);
  const res = await load({ ...read, context: { ...read.context, servicePath: DEFAULT_SERVICE } });
  if (isRecordMissing(res)) return null;
  if (!isReplyDone(res)) {
    return {
      status: failedReadStatus(res),
      message: `Cannot save #${recordId}: the saved model could not be loaded to check its columns.`,
    };
  }
  if (recordFunction === CbsRecordFunction.INSERT_ONLY) {
    return {
      status: CoreStatus.FOURZ37,
      message: `Model #${recordId} already exists. Open it with Edit to change it.`,
    };
  }
  const saved = parseModelConfigRecord(readCoreRecord(res.data)?.record);
  if (!saved) {
    return {
      status: CoreStatus.FIVEZ0,
      message: `Cannot save #${recordId}: the saved model fails its schema, so its columns can't be checked.`,
    };
  }

  const issues = savedModelIssues(request.data.record as ModelConfigRecord, saved);
  if (issues.length === 0) return null;
  return {
    status: CoreStatus.FOURZ37,
    message: issues[0].message,
    details: issues.map((i) => i.message),
  };
}

/**
 * The record a save or hold forwards, without its `auditData`: the core stamps the maker, checker,
 * times, status, branch and version itself, and takes a write without them (the REST samples).
 * Nothing the browser puts there reaches the core, so a maker can't name someone else as inputter
 * and pass Four-Eyes on their own record.
 */
export function withoutClientAudit(record: Record<string, unknown>): Record<string, unknown> {
  const { auditData: _audit, ...clean } = record;
  return clean;
}
