import { CBS_EDIT_MODE, CBS_RECORD_ORIGIN, CbsRecordStatus, type CbsScreenMode } from "@/types";
import { type CbsRecordAction, recordActionRight, recordActionRow } from "./record-actions";
import type { CbsAccessContext, CbsAccessResult } from "./types";

/** A record's fields are editable only in `EDIT`; `IDLE` and `VIEW` are read-only. */
export function isRecordEditable(mode: CbsScreenMode): boolean {
  return mode === CBS_EDIT_MODE;
}

/** Why the maker can't authorize or reverse: the button's tooltip and the proxy's 403 message. */
export const FOUR_EYES_REASON = "The maker can't authorize or reverse their own record.";

/** Why a record with no maker can't be authorized or reversed (the proxy refuses it with 409). */
export const NO_MAKER_REASON = "The record names no maker.";

/**
 * Four-Eyes: true when `userId` is the record's maker (`recInputter`), compared without case or
 * spaces. The screen uses it to disable Authorize and Reverse, and `/api/proxy` to refuse them.
 */
export function isRecordMaker(userId?: string | null, recordInputter?: string | null): boolean {
  return Boolean(
    userId && recordInputter && userId.trim().toUpperCase() === recordInputter.trim().toUpperCase(),
  );
}

/** The audit field a record's status is shown from. */
export interface RecordStatusSource {
  readonly recStatus?: string | null;
}

/**
 * The record status to show (the status badge, the audit panel); never a rule for a button.
 * A status the core sent is shown as it is; a new record, never saved, is `NEW`; otherwise ""
 * (unknown).
 */
export function resolveRecordStatus(
  audit: RecordStatusSource | null | undefined,
  origin?: CbsAccessContext["recordOrigin"],
): string {
  const sent = (audit?.recStatus ?? "").trim().toUpperCase();
  if (sent) return sent;
  return origin === CBS_RECORD_ORIGIN.NEW ? CbsRecordStatus.NEW : "";
}

/**
 * Whether each button of `RECORD_ACTIONS` is enabled for this user and record: its right, then
 * Four-Eyes for Authorize and Reverse. The record status plays no part; the core decides whether
 * the action is allowed on the record and the screen shows its answer.
 */
export function evaluateCbsAccess(context: CbsAccessContext = {}): CbsAccessResult {
  const { user, recordInputter, recordOrigin, mode } = context;
  const userId = context.userId ?? user?.userId;
  const grantedRights = (context.grantedRights ??
    user?.accessibility ??
    []) as CbsAccessResult["grantedRights"];
  const hasFunctionRight: CbsAccessResult["hasFunctionRight"] = (code) =>
    grantedRights.includes(code);
  const isFourEyesViolation = isRecordMaker(userId, recordInputter);
  const namesNoMaker = !(recordInputter ?? "").trim();

  const getDisableReason = (action: CbsRecordAction): string | null => {
    const row = recordActionRow(action);
    if (!row) return null;
    const right = recordActionRight(row, recordOrigin);
    if (right && !hasFunctionRight(right)) {
      return `Access Denied: Missing '${right}' capability in user profile.`;
    }
    if (row.fourEyes) {
      if (namesNoMaker) return NO_MAKER_REASON;
      if (isFourEyesViolation) return FOUR_EYES_REASON;
    }
    return null;
  };

  return {
    hasFunctionRight,
    can: (action) => getDisableReason(action) === null,
    getDisableReason,
    isReadOnly: mode !== CBS_EDIT_MODE,
    isFourEyesViolation,
    grantedRights,
  };
}
