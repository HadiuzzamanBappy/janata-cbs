import type { z } from "zod";
import {
  CBS_IDLE_MODE,
  CBS_RECORD_ORIGIN,
  CBS_SCREEN_MODES,
  CBS_VIEW_MODE,
  type CbsRecordOrigin,
  type CbsScreenMode,
} from "@/types";

/**
 * Resolves initial record ID from explicit prop, workbench tab state, or window location search.
 */
export function resolveInitialRecordId(initialId?: string, tabSearchId?: string): string {
  if (initialId?.trim()) {
    return initialId.trim().toUpperCase();
  }
  if (tabSearchId?.trim()) {
    return tabSearchId.trim().toUpperCase();
  }
  if (typeof window !== "undefined") {
    const p = new URLSearchParams(window.location.search);
    const urlId = p.get("recordId");
    if (urlId?.trim()) {
      return urlId.trim().toUpperCase();
    }
  }
  return "";
}

// Centrally derived from canonical CBS_SCREEN_MODES (Zero Magic Array)
const VALID_SCREEN_MODES = new Set<string>(CBS_SCREEN_MODES);

/**
 * Resolves initial screen mode from window location search, workbench tab state, or fallback logic.
 */
export function resolveInitialScreenMode(
  tabMode?: string,
  resolvedId?: string,
  fallbackMode: CbsScreenMode = CBS_IDLE_MODE,
): CbsScreenMode {
  if (typeof window !== "undefined") {
    const p = new URLSearchParams(window.location.search);
    const urlMode = p.get("mode");
    if (urlMode && VALID_SCREEN_MODES.has(urlMode)) {
      return urlMode as CbsScreenMode;
    }
  }

  if (tabMode && VALID_SCREEN_MODES.has(tabMode)) {
    return tabMode as CbsScreenMode;
  }

  return resolvedId ? CBS_VIEW_MODE : fallbackMode;
}

/**
 * Resolves initial form data from the tab cache (remount, pop-out, dock or reload).
 * A draft that passes the schema gets its defaults applied. A draft that fails it is the user's
 * unsaved work in progress (commit rules, such as required fields, are checked on Commit), so it
 * is kept as-is rather than replaced with the blank template.
 */
/**
 * The baseline a screen's dirty check starts from: the tab's saved baseline, or, when the tab has
 * none (a popup receives only the draft), the empty record for a new entry, which is a new entry's
 * baseline, and the draft for a loaded record, until reading the record sets the real baseline.
 */
export function resolveInitialBaseline<TRecord>(
  tabBaseline: TRecord | undefined,
  recordOrigin: CbsRecordOrigin | null | undefined,
  tabFormData: TRecord | undefined,
  initialData: TRecord,
): TRecord {
  if (tabBaseline != null) return tabBaseline;
  if (recordOrigin === CBS_RECORD_ORIGIN.NEW) return initialData;
  return tabFormData ?? initialData;
}

export function resolveInitialFormData<TRecord>(
  tabFormData: unknown,
  schema: z.ZodType<TRecord> | undefined,
  initialData: TRecord,
): TRecord {
  if (!tabFormData || typeof tabFormData !== "object") return initialData;
  const parsed = schema?.safeParse(tabFormData);
  return parsed?.success ? parsed.data : (tabFormData as TRecord);
}
