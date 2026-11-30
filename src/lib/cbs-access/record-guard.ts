import {
  CBS_FUNCTION_CODES,
  CBS_IDLE_MODE,
  CbsRecordFunction,
  CbsRecordStatus,
  type CbsScreenMode,
} from "@/types";
import type { CbsAccessContext, CbsAccessResult } from "./types";

/**
 * Designer field lock: a record's fields are editable only in Input ('I') mode.
 * In every other mode (Idle, See, Authorize, Hold, Delete, Reverse) the form is read-only.
 */
export function isRecordEditable(mode: CbsScreenMode): boolean {
  return mode === CbsRecordFunction.INPUT;
}

/**
 * The record function a screen mode reads with: the mode itself when it is a function (so
 * Authorize, Hold, Reverse... get the copy they act on), otherwise See (Idle).
 */
export function recordFunctionOfMode(mode: CbsScreenMode): CbsRecordFunction {
  return (CBS_FUNCTION_CODES as readonly string[]).includes(mode)
    ? (mode as CbsRecordFunction)
    : CbsRecordFunction.SEE;
}

/** Why the maker can't authorize: the Authorize tooltip and the proxy's 403 message. */
export const FOUR_EYES_REASON =
  "Four-Eyes Compliance: The Maker/Inputter cannot authorize or reverse their own transaction.";

/**
 * Four-Eyes: true when `userId` is the record's maker (`recInputter`), compared without case or
 * spaces. The screen uses it to disable Authorize, and `/api/proxy` to refuse the request.
 */
export function isRecordMaker(userId?: string | null, recordInputter?: string | null): boolean {
  return Boolean(
    userId && recordInputter && userId.trim().toUpperCase() === recordInputter.trim().toUpperCase(),
  );
}

/** The audit fields a record's status is worked out from. */
export interface RecordStatusSource {
  readonly recStatus?: string | null;
  readonly recAuthorizer?: string | null;
}

/**
 * The record's effective lifecycle status: the one rule the audit panel, the action bar and the
 * Authorize/Reverse choice all read, so they never disagree. The core mostly sends an empty
 * `recStatus`, so it is worked out in this order:
 * 1. A status the core sent is used as it is.
 * 2. No audit at all in Input mode: a NEW entry, never saved.
 * 3. Empty status in Authorize mode: UA (the core answered the read of the pending copy).
 * 4. Empty status with an authorizer: AU (someone authorized it).
 * 5. Otherwise "" (unknown); the rules then stay as strict as for a record with no status.
 * The core stays the authority: `/api/proxy` and the core refuse a wrong action whatever this says.
 */
export function resolveRecordStatus(
  audit: RecordStatusSource | null | undefined,
  mode?: CbsScreenMode | string,
): string {
  const sent = (audit?.recStatus ?? "").trim().toUpperCase();
  if (sent) return sent;
  if (!audit || Object.keys(audit).length === 0) {
    return mode === CbsRecordFunction.INPUT ? CbsRecordStatus.NEW : "";
  }
  if (mode === CbsRecordFunction.AUTHORIZE) return CbsRecordStatus.UA;
  if ((audit.recAuthorizer ?? "").trim()) return CbsRecordStatus.AU;
  return "";
}

/**
 * Pure, deterministic banking capability evaluator.
 * Evaluates user profile rights against record lifecycle state and Four-Eyes Maker-Checker compliance.
 */
export function evaluateCbsAccess(context: CbsAccessContext = {}): CbsAccessResult {
  const { user, recordStatus, recordInputter, mode = CBS_IDLE_MODE } = context;

  const userId = context.userId ?? user?.userId;
  const grantedRights = (context.grantedRights ??
    user?.accessibility ??
    []) as readonly CbsRecordFunction[];

  const hasRight = (code: CbsRecordFunction) => grantedRights.includes(code);

  const cleanStatus = (recordStatus || "").toUpperCase().trim();
  const isIdle = mode === CBS_IDLE_MODE;

  // Four-Eyes Rule: If the record has an inputter, the Maker cannot authorize or reverse their own transaction
  const isFourEyesViolation = isRecordMaker(userId, recordInputter);

  // 1. Can See: Requires 'S' right
  const canSee = hasRight(CbsRecordFunction.SEE);

  // 2. Can Input / Amend: Requires 'I' right
  const canInput = hasRight(CbsRecordFunction.INPUT);

  // 3. Can Delete: Requires 'D' right and either the Delete ('D') record function on a record the
  //    core holds (UA or AU), or Authorize mode on the maker's own pending (UA) record: Four-Eyes
  //    stops them authorizing it, so they may withdraw it. Never NEW, never an unknown status.
  const isDeleteMode = mode === CbsRecordFunction.DELETE;
  const isMakerWithdraw =
    mode === CbsRecordFunction.AUTHORIZE &&
    cleanStatus === CbsRecordStatus.UA &&
    isFourEyesViolation;
  const canDelete =
    hasRight(CbsRecordFunction.DELETE) &&
    ((isDeleteMode && (cleanStatus === CbsRecordStatus.UA || cleanStatus === CbsRecordStatus.AU)) ||
      isMakerWithdraw);

  // 4. Can Hold: Requires the 'H' right (as the proxy does) on non-authorized drafts
  const canHold = hasRight(CbsRecordFunction.HOLD) && !isIdle && cleanStatus !== CbsRecordStatus.AU;

  // 5. Can Authorize: Requires 'A' right, pending 'UA' status, not in IDLE, and passes Four-Eyes
  const canAuthorize =
    hasRight(CbsRecordFunction.AUTHORIZE) &&
    !isIdle &&
    cleanStatus === CbsRecordStatus.UA &&
    !isFourEyesViolation;

  // 6. Can Reverse: Requires 'R' right on a live 'AU' record, or in Authorize mode on the pending
  //    'UA' request the checker rejects (the same REV verb). Four-Eyes applies as for Authorize.
  const isRejectable = mode === CbsRecordFunction.AUTHORIZE && cleanStatus === CbsRecordStatus.UA;
  const canReverse =
    hasRight(CbsRecordFunction.REVERSE) &&
    !isIdle &&
    (cleanStatus === CbsRecordStatus.AU || isRejectable) &&
    !isFourEyesViolation;

  // 7. Can List: Requires 'L' right
  const canList = hasRight(CbsRecordFunction.LIST);

  // 8. Screen Read-Only: Locked if viewing, in action execution modes, or lacking 'I' right
  const isReadOnly =
    mode === CbsRecordFunction.SEE ||
    mode === CbsRecordFunction.HOLD ||
    mode === CbsRecordFunction.AUTHORIZE ||
    mode === CbsRecordFunction.DELETE ||
    mode === CbsRecordFunction.REVERSE ||
    !canInput;

  // 9. View-Only: See and Authorize lock the action bar's Commit/Validate/Hold (other modes keep them)
  const isViewOnly = mode === CbsRecordFunction.SEE || mode === CbsRecordFunction.AUTHORIZE;

  const getDisableReason = (action: CbsRecordFunction): string | null => {
    if (!hasRight(action)) {
      return `Access Denied: Missing '${action}' capability in user profile.`;
    }

    if (action === CbsRecordFunction.AUTHORIZE) {
      if (isFourEyesViolation) {
        return FOUR_EYES_REASON;
      }
      if (cleanStatus && cleanStatus !== CbsRecordStatus.UA) {
        return `Cannot Authorize: Record status is '${cleanStatus}' (must be pending '${CbsRecordStatus.UA}').`;
      }
    }

    if (action === CbsRecordFunction.DELETE) {
      if (isMakerWithdraw) return null;
      if (!isDeleteMode) {
        return "Delete is available only in Delete ('D') mode, or to the maker of a pending record in Authorize mode.";
      }
      if (cleanStatus === CbsRecordStatus.NEW) {
        return "Cannot Delete: The new record was never saved.";
      }
      if (cleanStatus !== CbsRecordStatus.UA && cleanStatus !== CbsRecordStatus.AU) {
        return `Cannot Delete: Record status is '${cleanStatus}' (must be '${CbsRecordStatus.UA}' or '${CbsRecordStatus.AU}').`;
      }
    }

    if (action === CbsRecordFunction.REVERSE) {
      if (isFourEyesViolation) {
        return FOUR_EYES_REASON;
      }
      if (cleanStatus !== CbsRecordStatus.AU && !isRejectable) {
        return `Cannot Reverse: Record status is '${cleanStatus}' (must be live '${CbsRecordStatus.AU}', or pending '${CbsRecordStatus.UA}' in Authorize mode).`;
      }
    }

    if (action === CbsRecordFunction.HOLD) {
      if (cleanStatus === CbsRecordStatus.AU) {
        return "Cannot Hold: Record is already authorized.";
      }
    }

    if (action === CbsRecordFunction.INPUT && isReadOnly) {
      return "Screen is in Read-Only mode.";
    }

    return null;
  };

  return {
    hasFunctionRight: hasRight,
    canSee,
    canInput,
    canDelete,
    canHold,
    canAuthorize,
    canReverse,
    canList,
    isReadOnly,
    isViewOnly,
    isFourEyesViolation,
    getDisableReason,
    grantedRights,
  };
}
