"use client";

import * as React from "react";
import type { CbsHotkeysHandlers, UseCbsHotkeysOptions } from "./types";

/**
 * Whether the screen is the one on show. The dashboard keeps every open tab mounted and says which
 * one shows; a screen on its own (a popup) always does.
 */
export const ScreenShownContext = React.createContext(true);

/**
 * Minimal 1-to-1 mapping between plain Function Keys and core screen actions.
 */
const CBS_FKEY_ACTION_MAP: Record<string, keyof CbsHotkeysHandlers> = {
  F2: "onCreateNew",
  F5: "onCommit",
  F6: "onHold",
  F7: "onValidate",
  F8: "onAuthorize",
  F10: "onDelete",
};

/** An open dialog or popover, as Base UI marks one. */
const OPEN_DIALOG = '[role="dialog"][data-open]';

/**
 * Check if a dialog or popover is currently open on screen.
 */
function isModalActive(): boolean {
  return document.querySelector(OPEN_DIALOG) !== null;
}

/**
 * Universal CBS screen keyboard dispatcher.
 * Binds minimal screen function keys (F2, F5–F8, F10) and Escape (1 hotkey per operation), only for
 * the screen on show: a key must never save or authorize a record in a hidden tab.
 */
export function useCbsHotkeys({ handlers }: UseCbsHotkeysOptions): void {
  const isShown = React.useContext(ScreenShownContext);
  const handlersRef = React.useRef(handlers);
  handlersRef.current = handlers;

  React.useEffect(() => {
    if (!isShown) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      // 1. Only screen keys, and never during IME composition or behind an open dialog. The key comes
      // first: the dialog check scans the page, so ordinary typing must not reach it
      const isScreenKey = e.key === "Escape" || e.key in CBS_FKEY_ACTION_MAP;
      if (!isScreenKey || e.isComposing || isModalActive()) return;

      const currentHandlers = handlersRef.current;

      // 2. Escape: Return to search/idle
      if (e.key === "Escape") {
        if (currentHandlers.onReturn) {
          e.preventDefault();
          currentHandlers.onReturn();
        }
        return;
      }

      // 3. Banking F-keys must be plain (do not intercept Alt+F4, Ctrl+F5, Shift+F10, etc.)
      const isPlainKey = !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey;
      if (!isPlainKey) return;

      const action = currentHandlers[CBS_FKEY_ACTION_MAP[e.key]];
      if (action) {
        e.preventDefault();
        action();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isShown]);
}
