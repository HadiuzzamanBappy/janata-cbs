// ============================================================================
// CBS Screen Action Bar: which buttons a state shows, and whether each is enabled
// ============================================================================

import {
  type CbsAccessResult,
  type CbsRecordAction,
  RECORD_ACTIONS,
  shownStates,
} from "@/lib/cbs-access";
import { CBS_IDLE_MODE, type CbsScreenMode } from "@/types";

export interface CbsActionBarItem {
  readonly action: CbsRecordAction;
  readonly enabled: boolean;
  readonly reason?: string;
}

export interface CbsActionBarOptions {
  readonly mode: CbsScreenMode;
  /** The record ID typed in the lookup; the IDLE buttons need one */
  readonly searchVal?: string;
  readonly submitting?: boolean;
  /** Rights and Four-Eyes for the user and record (callers obtain it via `useCbsAccess()`) */
  readonly access: CbsAccessResult;
  /** The screen's handler for each button; a button without one stays disabled */
  readonly handlers: Partial<Record<CbsRecordAction, () => void>>;
}

/**
 * The toolbar buttons of a form state, in `RECORD_ACTIONS` order (the record lookup draws
 * `FIND` and `NEW_ID`): IDLE's own, or every VIEW and EDIT button while a record is open. A
 * button is enabled when the screen handles it, nothing is being sent, IDLE has a record ID, and
 * `access.getDisableReason` allows it (right, state, open record, Four-Eyes).
 */
export function resolveCbsActionBar({
  mode,
  searchVal = "",
  submitting = false,
  access,
  handlers,
}: CbsActionBarOptions): CbsActionBarItem[] {
  const needsId = mode === CBS_IDLE_MODE && !searchVal.trim();
  const states = shownStates(mode);
  const actions = [
    ...new Set(
      RECORD_ACTIONS.filter((row) => states.includes(row.state) && !row.inLookup).map(
        (row) => row.action,
      ),
    ),
  ];
  return actions.map((action) => {
    const reason = needsId ? "Enter or select a Record ID" : access.getDisableReason(action);
    return {
      action,
      enabled: Boolean(handlers[action]) && !submitting && !reason,
      reason: reason ?? undefined,
    };
  });
}
