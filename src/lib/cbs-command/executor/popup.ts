import { clientConfig } from "@/lib/core-config";
import { cbsStorage, generateIdempotencyKey } from "@/lib/core-utils";
import { CBS_SCREEN_COMPONENTS, CbsRecordFunction, openFunctionOfLetter } from "@/types";
import type { ExecutionOptions, ParsedCommand } from "../types";
import { resolveScreenId } from "./adapter";

/**
 * Spawns a detached browser popup window for dual-monitor banking operations.
 */
export function spawnDetachedPopupWindow(parsed: ParsedCommand, options?: ExecutionOptions): void {
  if (typeof window === "undefined") return;

  const params = new URLSearchParams();
  const title = options?.title || parsed.title;
  const mode = options?.screenMode || parsed.screenMode;
  const recordId = options?.recordId || parsed.recordId;
  const openFunction = options?.openFunction ?? openFunctionOfLetter(parsed.functionCode);

  params.set("title", title);
  const component =
    parsed.type === "INQUIRY"
      ? CBS_SCREEN_COMPONENTS.INQUIRY_SCREEN
      : CBS_SCREEN_COMPONENTS.DYNAMIC_FORM;
  params.set("component", component);
  if (mode) params.set("mode", mode);
  if (recordId) params.set("recordId", recordId);
  if (openFunction !== CbsRecordFunction.SEE) params.set("fn", openFunction);
  if (options?.recordOrigin) params.set("origin", options.recordOrigin);

  const inquiry = options?.inquiryState;
  if (inquiry?.step) params.set("step", inquiry.step);
  if (inquiry?.currentPage && inquiry.currentPage > 1) {
    params.set("page", String(inquiry.currentPage));
  }
  const cleanApp = parsed.application.replace(/[^a-zA-Z0-9]/g, "_");
  const tabId = options?.tabId || `popup_${cleanApp}_${generateIdempotencyKey()}`;
  params.set("tabId", tabId);

  // Form drafts are staged by the caller with `setWorkbenchDraft` (cbs-screen) under this tabId.
  // Criteria ride in session storage too, so large filters never travel in the URL.
  if (inquiry?.criteria && Object.keys(inquiry.criteria).length > 0) {
    cbsStorage.writeJson("session", clientConfig.storage.session.criteria(tabId), inquiry.criteria);
  }

  const screenAppKey = resolveScreenId(parsed);
  const screenUrl = `${clientConfig.routes.screen}/${encodeURIComponent(screenAppKey)}?${params.toString()}`;
  const popupFeatures = [
    "popup=yes",
    "width=1160",
    "height=800",
    "resizable=yes",
    "scrollbars=yes",
  ].join(",");

  const windowName = `screen_${cleanApp}_${generateIdempotencyKey()}`;
  const win = window.open(screenUrl, windowName, popupFeatures);
  if (win) win.focus();
}
