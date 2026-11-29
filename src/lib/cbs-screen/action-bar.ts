// ============================================================================
// CBS Screen Action Bar Capability Decision Engine
// ============================================================================

import type { CbsAccessResult } from "@/lib/cbs-access";
import { CBS_IDLE_MODE, CbsRecordFunction, CbsRecordStatus, type CbsScreenMode } from "@/types";

export interface ActionCapability {
  readonly enabled: boolean;
  readonly reason?: string;
}

export interface CbsActionBarCapabilities {
  // Idle state actions
  readonly amend: ActionCapability;
  readonly view: ActionCapability;
  readonly performAction: ActionCapability;

  // Active state actions
  readonly commit: ActionCapability;
  readonly validate: ActionCapability;
  readonly hold: ActionCapability;
  readonly delete: ActionCapability;
  readonly authorize: ActionCapability;
  readonly reverse: ActionCapability;
  readonly process: ActionCapability;
  readonly returnToSearch: ActionCapability;
}

export interface CbsActionBarOptions {
  readonly mode: CbsScreenMode;
  readonly searchVal?: string;
  readonly recordStatus?: string;
  readonly command?: string;
  readonly submitting?: boolean;
  /** Resolved RIDASHL + Four-Eyes access (callers obtain it via `useCbsAccess()`). */
  readonly access: CbsAccessResult;
  // Handlers passed from screen
  readonly onAmend?: () => void;
  readonly onView?: () => void;
  readonly onPerformAction?: () => void;
  readonly onSubmit?: () => void;
  readonly onValidate?: () => void;
  readonly onHold?: () => void;
  readonly onDelete?: () => void;
  readonly onAuthorizeReverse?: () => void;
  readonly onProcessAction?: () => void;
  readonly onReturnToSearch?: () => void;
}

/**
 * Pure, headless capability decision engine for the CBS Action Toolbar.
 * Implements deterministic enabled/disabled matrix and permission enforcement.
 */
export function resolveCbsActionBar({
  mode,
  searchVal = "",
  recordStatus,
  submitting = false,
  access,
  onAmend,
  onView,
  onPerformAction,
  onSubmit,
  onValidate,
  onHold,
  onDelete,
  onAuthorizeReverse,
  onProcessAction,
  onReturnToSearch,
}: CbsActionBarOptions): CbsActionBarCapabilities {
  const hasTargetId = Boolean(searchVal.trim());
  const cleanStatus = (recordStatus || "").toUpperCase().trim();
  const isIdle = mode === CBS_IDLE_MODE;
  const isSee = mode === CbsRecordFunction.SEE;
  const isAuth = mode === CbsRecordFunction.AUTHORIZE;
  const { isViewOnly } = access; // See/Authorize lock Commit/Validate/Hold (rule lives in cbs-access)
  // A new entry is told by its status (NEW, from `resolveRecordStatus`), not by the search box:
  // the header never passes `searchVal` here, and a new entry often has an allocated ID already.
  const isCreate = mode === CbsRecordFunction.INPUT && cleanStatus === CbsRecordStatus.NEW;
  const isEdit = mode === CbsRecordFunction.INPUT && !isCreate;

  // 1. Idle Amend (Pencil)
  const amendEnabled = Boolean(isIdle && onAmend && !submitting && hasTargetId && access.canInput);
  const amendReason = !hasTargetId
    ? "Enter or select a Record ID to edit"
    : !access.canInput
      ? access.getDisableReason(CbsRecordFunction.INPUT) || "Requires Input/Amend ('I') permission"
      : undefined;

  // 2. Idle View (Search)
  const viewEnabled = Boolean(isIdle && onView && !submitting && hasTargetId && access.canSee);
  const viewReason = !hasTargetId
    ? "Enter or select a Record ID to view"
    : !access.canSee
      ? access.getDisableReason(CbsRecordFunction.SEE) || "Requires See ('S') permission"
      : undefined;

  // 3. Idle Perform Action (Wrench)
  const performActionEnabled = Boolean(isIdle && onPerformAction && !submitting && hasTargetId);
  const performActionReason = !onPerformAction
    ? "No lifecycle action available for this record"
    : !hasTargetId
      ? "Enter or select a Record ID to perform action"
      : undefined;

  // 4. Commit / Save (Check ✓)
  const commitEnabled = Boolean(!isViewOnly && onSubmit && !submitting && access.canInput);
  const commitReason = isViewOnly
    ? "Disabled in View mode (Read-Only)"
    : !access.canInput
      ? access.getDisableReason(CbsRecordFunction.INPUT) || "Requires Input ('I') permission"
      : undefined;

  // 5. Validate (?✓)
  const validateEnabled = Boolean(!isViewOnly && onValidate && !submitting && access.canInput);
  const validateReason = isViewOnly
    ? "Disabled in View mode"
    : !access.canInput
      ? access.getDisableReason(CbsRecordFunction.INPUT) || "Requires Input ('I') permission"
      : undefined;

  // 6. Hold (❚❚)
  const holdEnabled = Boolean(!isViewOnly && onHold && !submitting && access.canHold);
  const holdReason = isViewOnly
    ? "Disabled in View mode"
    : !access.canHold
      ? access.getDisableReason(CbsRecordFunction.HOLD) ||
        "Requires Input ('I') permission to hold draft"
      : undefined;

  // 7. Delete (✕) - Allowed in Edit ('I') or Authorize ('A') mode to discard/reject unapproved draft
  const deleteEnabled = Boolean((isEdit || isAuth) && onDelete && !submitting && access.canDelete);
  const deleteReason = isSee
    ? "Disabled in View mode"
    : isCreate
      ? "Cannot delete an unsaved new record"
      : !access.canDelete
        ? access.getDisableReason(CbsRecordFunction.DELETE) || "Requires Delete ('D') permission"
        : undefined;

  // 8. Authorize (✓✓) - Only permitted in Authorize ('A') mode for unauthorized records (UA)
  const isPendingAuth =
    !cleanStatus || cleanStatus === CbsRecordStatus.UA || cleanStatus === CbsRecordStatus.NEW;
  const authorizeEnabled = Boolean(
    isAuth && onAuthorizeReverse && !submitting && access.canAuthorize && isPendingAuth,
  );
  const authorizeReason = isSee
    ? "Disabled in View mode"
    : isCreate
      ? "Cannot authorize an uncommitted record"
      : cleanStatus === CbsRecordStatus.AU
        ? "Record is already authorized. Use Reversal (✕✓) instead."
        : !access.canAuthorize
          ? access.getDisableReason(CbsRecordFunction.AUTHORIZE) ||
            "Requires Authorize ('A') permission"
          : undefined;

  // 9. Reverse (✕✓) - Only permitted in Authorize ('A') or Reverse ('R') mode for live authorized records (AU)
  const isLiveAU = cleanStatus === CbsRecordStatus.AU;
  const isRevOrAuth = isAuth || mode === CbsRecordFunction.REVERSE;
  const reverseEnabled = Boolean(
    isRevOrAuth && onAuthorizeReverse && !submitting && access.canReverse && isLiveAU,
  );
  const reverseReason = isSee
    ? "Disabled in View mode"
    : isCreate
      ? "Cannot reverse an uncommitted record"
      : cleanStatus !== CbsRecordStatus.AU
        ? `Cannot Reverse: Record status is '${cleanStatus || CbsRecordStatus.NEW}' (must be live 'AU').`
        : !access.canReverse
          ? access.getDisableReason(CbsRecordFunction.REVERSE) ||
            "Requires Reverse ('R') permission"
          : undefined;

  // 10. Process (▶)
  const processEnabled = Boolean(!submitting && onProcessAction);

  // 11. Return to Search (⬆)
  const returnToSearchEnabled = Boolean(onReturnToSearch && !submitting);

  return {
    amend: { enabled: amendEnabled, reason: amendReason },
    view: { enabled: viewEnabled, reason: viewReason },
    performAction: { enabled: performActionEnabled, reason: performActionReason },
    commit: { enabled: commitEnabled, reason: commitReason },
    validate: { enabled: validateEnabled, reason: validateReason },
    hold: { enabled: holdEnabled, reason: holdReason },
    delete: { enabled: deleteEnabled, reason: deleteReason },
    authorize: { enabled: authorizeEnabled, reason: authorizeReason },
    reverse: { enabled: reverseEnabled, reason: reverseReason },
    process: { enabled: processEnabled },
    returnToSearch: { enabled: returnToSearchEnabled },
  };
}
