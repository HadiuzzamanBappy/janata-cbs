import {
  CBS_EDIT_MODE,
  CBS_IDLE_MODE,
  CBS_RECORD_ORIGIN,
  CBS_VIEW_MODE,
  type CbsRecordOrigin,
  type CbsScreenMode,
} from "@/types";

/** Why a record asked for in EDIT opened in VIEW. */
export const NO_UPDATE_RIGHT_REASON = "Opened for viewing: you don't have the Update ('U') right.";

export interface LoadedStateInput {
  /** The core returned the record (`GET` + `S`) */
  readonly found: boolean;
  /** The state asked for: a typed `I` or Edit asks for EDIT; everything else for VIEW */
  readonly requested: CbsScreenMode;
  /** The user holds the Update (`U`) right */
  readonly canUpdate: boolean;
}

export interface LoadedState {
  readonly origin: CbsRecordOrigin | null;
  readonly mode: CbsScreenMode;
  /** Shown when the state differs from the one asked for */
  readonly reason?: string;
}

/**
 * What a form shows once its record read answers. A requested state is a request; the record
 * answers it:
 * - found: `loaded`, in EDIT when asked for and the user may update, otherwise VIEW (with the
 *   reason when EDIT was asked for);
 * - not found when EDIT was asked for: a `new` record in EDIT;
 * - not found otherwise: back to IDLE.
 * A typed command, an inquiry row and a reopened tab or popup all go through this one rule, in
 * the operational form and in every designer.
 */
export function resolveLoadedState({ found, requested, canUpdate }: LoadedStateInput): LoadedState {
  const wantsEdit = requested === CBS_EDIT_MODE;
  if (found) {
    if (wantsEdit && !canUpdate) {
      return {
        origin: CBS_RECORD_ORIGIN.LOADED,
        mode: CBS_VIEW_MODE,
        reason: NO_UPDATE_RIGHT_REASON,
      };
    }
    return { origin: CBS_RECORD_ORIGIN.LOADED, mode: wantsEdit ? CBS_EDIT_MODE : CBS_VIEW_MODE };
  }
  if (wantsEdit) return { origin: CBS_RECORD_ORIGIN.NEW, mode: CBS_EDIT_MODE };
  return { origin: null, mode: CBS_IDLE_MODE };
}
