import {
  CBS_EDIT_MODE,
  CBS_FUNCTION_DEFINITIONS,
  CBS_IDLE_MODE,
  CBS_RECORD_ORIGIN,
  CBS_VIEW_MODE,
  type CbsOpenFunction,
  CbsRecordFunction,
  type CbsRecordOrigin,
  type CbsScreenMode,
} from "@/types";

/** The state a record opened with a function shows: EDIT for `I`, VIEW for the others. */
export function modeOfOpenFunction(openFunction: CbsOpenFunction): CbsScreenMode {
  return openFunction === CbsRecordFunction.INPUT ? CBS_EDIT_MODE : CBS_VIEW_MODE;
}

/**
 * What a record was opened to do (`Authorize`, `Delete`, `Reverse`), for the message on opening;
 * `null` for `S` and `I`, which have their own, and with no record.
 */
export function openPurpose(openFunction?: CbsOpenFunction | null): string | null {
  if (!openFunction) return null;
  if (openFunction === CbsRecordFunction.SEE || openFunction === CbsRecordFunction.INPUT) {
    return null;
  }
  return CBS_FUNCTION_DEFINITIONS[openFunction].label;
}

/**
 * The function a reopened tab or popup reads its record with: the one it was opened with, or for
 * a tab saved without one, `I` in EDIT and `S` otherwise.
 */
export function reopenFunction(
  saved: CbsOpenFunction | null | undefined,
  mode: CbsScreenMode,
): CbsOpenFunction {
  return saved ?? (mode === CBS_EDIT_MODE ? CbsRecordFunction.INPUT : CbsRecordFunction.SEE);
}

export interface LoadedStateInput {
  /** The core returned the record (`GET` + the open function) */
  readonly found: boolean;
  /** No record, and the core permits a new one with this ID (207) */
  readonly newId?: boolean;
  /** The function the record was opened with */
  readonly openFunction: CbsOpenFunction;
}

export interface LoadedState {
  readonly origin: CbsRecordOrigin | null;
  readonly mode: CbsScreenMode;
}

/**
 * What a form shows once its record read (`GET` + the open function) answers:
 * - found: `loaded`, in EDIT when opened with `I`, otherwise VIEW;
 * - no record, and the core permits a new one with this ID (207, on `I`): a `new` record in EDIT;
 * - not found otherwise, on `I` too: back to IDLE.
 * A typed command, an inquiry row and a reopened tab or popup all go through this one rule, in
 * the operational form and in every designer.
 */
export function resolveLoadedState({ found, newId, openFunction }: LoadedStateInput): LoadedState {
  if (found) return { origin: CBS_RECORD_ORIGIN.LOADED, mode: modeOfOpenFunction(openFunction) };
  if (newId && openFunction === CbsRecordFunction.INPUT) {
    return { origin: CBS_RECORD_ORIGIN.NEW, mode: CBS_EDIT_MODE };
  }
  return { origin: null, mode: CBS_IDLE_MODE };
}
