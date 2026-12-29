import { type AuditStamp, recordStatusOf } from "@/lib/data-schemas";
import {
  CBS_EDIT_MODE,
  CBS_IDLE_MODE,
  CBS_RECORD_ORIGIN,
  CbsRecordStatus,
  type CbsScreenMode,
  recordStatusName,
} from "@/types";
import {
  CBS_RECORD_ACTION,
  type CbsRecordAction,
  type RecordActionCase,
  type RecordActionRow,
  recordActionRight,
  recordActionRow,
} from "./record-actions";
import type { CbsAccessContext, CbsAccessResult } from "./types";

/** A record's fields are editable only in `EDIT`; `IDLE` and `VIEW` are read-only. */
export function isRecordEditable(mode: CbsScreenMode): boolean {
  return mode === CBS_EDIT_MODE;
}

/** Why the maker can't verify, authorize or reject: the proxy's 403 message. */
export const FOUR_EYES_REASON = "The maker can't verify, authorize or reject their own record.";

/** Why a record with no maker can't be verified, authorized or rejected (the proxy refuses it too). */
export const NO_MAKER_REASON = "The record names no maker.";

/** Why another user can't discard a held draft: only the screen checks it, the core decides. */
export const DRAFT_OWNER_REASON = "Only the user who held this draft can discard it.";

/** Why no record button works when the read failed or hasn't answered: there is nothing to act on. */
const NOT_LOADED_REASON = "No record is loaded. Return, then open it again.";

/**
 * Four-Eyes: true when `userId` is the record's maker (`inputter`), compared without case or
 * spaces. The screen uses it to disable Verify, Authorize and Reject, and `/api/proxy` to refuse them.
 */
export function isRecordMaker(userId?: string | null, recordInputter?: string | null): boolean {
  return Boolean(
    userId && recordInputter && userId.trim().toUpperCase() === recordInputter.trim().toUpperCase(),
  );
}

/**
 * The record status to show (the audit panel): a new record, never saved, is `NEW`; otherwise the
 * status the core sent, a missing one read as `LIVE` as the core reads it.
 */
export function resolveRecordStatus(
  stamp: AuditStamp | undefined,
  origin?: CbsAccessContext["recordOrigin"],
): CbsRecordStatus {
  return origin === CBS_RECORD_ORIGIN.NEW ? CbsRecordStatus.NEW : recordStatusOf(stamp);
}

/** `'S' or 'D' ('LIVE')`: the open records a row's cases name, for its disable reason. */
function describeCases(cases: readonly RecordActionCase[]): string {
  const anyOf = (names: readonly string[]) => names.map((name) => `'${name}'`).join(" or ");
  return cases
    .map(({ openedWith, statuses, makerOnly }) => {
      const list = anyOf(statuses.map(recordStatusName));
      return `${anyOf(openedWith)} (${list}${makerOnly ? ", by its maker" : ""})`;
    })
    .join(", or ");
}

/**
 * Why a row's open-record rules refuse this record, or null: the record must match one of its
 * cases (opened with that function, with one of its statuses) and must not have a blocked status.
 * A status the core didn't send is `LIVE`, as the core reads it.
 */
function openRecordReason(
  row: RecordActionRow,
  context: { openFunction?: string | null; status: string; isMaker: boolean },
): string | null {
  const { openFunction, status, isMaker } = context;
  if (row.cases) {
    const ownCases = row.cases.filter((c) =>
      (c.openedWith as readonly (string | null | undefined)[]).includes(openFunction),
    );
    const matches = ownCases.filter((c) => (c.statuses as readonly string[]).includes(status));
    if (matches.length > 0 && !matches.some((c) => !c.makerOnly || isMaker)) {
      return DRAFT_OWNER_REASON;
    }
    if (matches.length === 0) {
      const wrongStatus = ownCases.length > 0;
      const prefix = wrongStatus ? `Record status is '${recordStatusName(status)}'. ` : "";
      return `${prefix}Only on a record opened with ${describeCases(row.cases)}.`;
    }
  }
  if ((row.blockedStatuses as readonly string[] | undefined)?.includes(status)) {
    return `Not on a record with status '${recordStatusName(status)}'.`;
  }
  return null;
}

/** Why a row can't run in this state: Commit, Validate and Hold need EDIT; the others VIEW. */
function stateReason(row: RecordActionRow, mode?: CbsScreenMode): string | null {
  if (!mode || row.state === mode) return null;
  return row.state === CBS_EDIT_MODE
    ? "Only while editing: return, then open the record with Edit ('I')."
    : "Not while the record is open for editing.";
}

/**
 * Whether each button of `RECORD_ACTIONS` is enabled for this user and record, in this order: its
 * right, a loaded record, the one its row acts on (open function and status), its state, then Four-Eyes
 * for Verify, Authorize and Reject. The core still answers whether the action is allowed.
 */
export function evaluateCbsAccess(context: CbsAccessContext = {}): CbsAccessResult {
  const { user, recordInputter, recordOrigin, mode, openFunction } = context;
  // A record never saved has no status from the core, and must not read as LIVE
  const status =
    recordOrigin === CBS_RECORD_ORIGIN.NEW
      ? CbsRecordStatus.NEW
      : (context.recordStatus ?? "").trim().toUpperCase();
  const userId = context.userId ?? user?.userId;
  const grantedRights = (context.grantedRights ??
    user?.accessibility ??
    []) as CbsAccessResult["grantedRights"];
  const hasFunctionRight: CbsAccessResult["hasFunctionRight"] = (code) =>
    grantedRights.includes(code);
  const isFourEyesViolation = isRecordMaker(userId, recordInputter);
  const namesNoMaker = !(recordInputter ?? "").trim();

  const getDisableReason = (action: CbsRecordAction): string | null => {
    const row = recordActionRow(action, mode);
    if (!row) return null;
    const right = recordActionRight(row, recordOrigin);
    if (right && !hasFunctionRight(right)) {
      return `Access Denied: Missing '${right}' capability in user profile.`;
    }
    const actsOnRecord = row.state !== CBS_IDLE_MODE && action !== CBS_RECORD_ACTION.RETURN;
    if (recordOrigin === null && actsOnRecord) return NOT_LOADED_REASON;
    const refused =
      openRecordReason(row, { openFunction, status, isMaker: isFourEyesViolation }) ??
      stateReason(row, mode);
    if (refused) return refused;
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
