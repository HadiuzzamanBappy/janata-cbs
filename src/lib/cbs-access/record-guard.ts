import { CBS_EDIT_MODE, CBS_RECORD_ORIGIN, CbsRecordStatus, type CbsScreenMode } from "@/types";
import {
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

/** `'A' ('UA'), or 'R' ('AU')`: the open records a row's cases name, for its disable reason. */
function describeCases(cases: readonly RecordActionCase[]): string {
  return cases
    .map(({ openedWith, statuses, makerOnly }) => {
      const list = statuses.map((status) => `'${status}'`).join(" or ");
      return `'${openedWith}' (${list}${makerOnly ? ", by its maker" : ""})`;
    })
    .join(", or ");
}

/**
 * Why a row's open-record rules refuse this record, or null: the record must match one of its
 * cases (opened with that function, with one of its statuses; a status the core didn't send counts
 * by the open function alone) and must not have a blocked status.
 */
function openRecordReason(
  row: RecordActionRow,
  context: { openFunction?: string | null; status: string; isMaker: boolean },
): string | null {
  const { openFunction, status, isMaker } = context;
  if (row.cases) {
    const matches = row.cases.some(
      (c) =>
        c.openedWith === openFunction &&
        (!status || (c.statuses as readonly string[]).includes(status)) &&
        (!c.makerOnly || isMaker),
    );
    if (!matches) {
      const ownCases = row.cases.filter((c) => c.openedWith === openFunction);
      const wrongStatus =
        status &&
        ownCases.length > 0 &&
        !ownCases.some((c) => (c.statuses as readonly string[]).includes(status));
      const prefix = wrongStatus ? `Record status is '${status}'. ` : "";
      return `${prefix}Only on a record opened with ${describeCases(row.cases)}.`;
    }
  }
  if (status && (row.blockedStatuses as readonly string[] | undefined)?.includes(status)) {
    return `Not on a record with status '${status}'.`;
  }
  return null;
}

/** Why a row can't run in this state: Commit, Validate and Hold need EDIT; Delete, Authorize and Reverse VIEW. */
function stateReason(row: RecordActionRow, mode?: CbsScreenMode): string | null {
  if (!mode || row.state === mode) return null;
  return row.state === CBS_EDIT_MODE
    ? "Only while editing: return, then open the record with Edit ('I')."
    : "Not while the record is open for editing.";
}

/**
 * Whether each button of `RECORD_ACTIONS` is enabled for this user and record, in this order: its
 * right, the open record its row acts on (open function and status), its state, then Four-Eyes
 * for Authorize and Reverse. The core still answers whether the action is allowed.
 */
export function evaluateCbsAccess(context: CbsAccessContext = {}): CbsAccessResult {
  const { user, recordInputter, recordOrigin, mode, openFunction } = context;
  const status = (context.recordStatus ?? "").trim().toUpperCase();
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
