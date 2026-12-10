import type { ConfirmDialogOptions, WorkbenchTab } from "@/store";
import { CBS_EDIT_MODE } from "@/types";

/**
 * Determines whether a tab contains unsaved or modified inputs.
 * Only a form in EDIT can hold unsaved changes; IDLE and VIEW are never dirty.
 */
export function isTabDirty(tab: WorkbenchTab): boolean {
  if (tab.screenMode !== CBS_EDIT_MODE) {
    return false;
  }
  return tab.isDirty === true;
}

/**
 * Safely closes a tab, prompting for confirmation if unsaved changes exist.
 */
export function promptCloseTab(
  tab: WorkbenchTab,
  onConfirmClose: () => void,
  confirm: (options: ConfirmDialogOptions) => void,
): void {
  if (isTabDirty(tab)) {
    confirm({
      title: `Close "${tab.title}"?`,
      message: "You have unsaved changes in this tab. Closing it will discard your edits.",
      variant: "destructive",
      confirmText: "Discard & Close",
      onConfirm: onConfirmClose,
    });
  } else {
    onConfirmClose();
  }
}
