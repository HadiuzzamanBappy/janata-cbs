import {
  CBS_EDIT_MODE,
  CBS_IDLE_MODE,
  CBS_RECORD_ORIGIN,
  CBS_VIEW_MODE,
  type CbsOpenFunction,
  CbsRecordFunction,
  type CbsRecordOrigin,
  type CbsScreenMode,
} from "@/types";

/** The buttons a form offers, across its three states. */
export const CBS_RECORD_ACTION = {
  /** IDLE: read the record (`GET` + `S`), then `VIEW`. */
  LOAD: "load",
  /** IDLE: open the record for input (`GET` + `I`, the core locks it), then `EDIT`. */
  AMEND: "amend",
  /** IDLE: the record finder (`GET` + `L`); the ID picked or typed opens with `GET` + `I`. */
  FIND: "find",
  /** IDLE: a new ID (`GET` + `ID`), then `EDIT` with a new record. */
  NEW_ID: "newId",
  /** VIEW: open the record shown for input (`GET` + `I`, the core locks it), then `EDIT`. */
  EDIT: "edit",
  /** VIEW: `PUT` + `A`. */
  AUTHORIZE: "authorize",
  /** VIEW: `REV` + `R`; the core treats it as a reject on a pending copy, a reversal on a live one. */
  REVERSE: "reverse",
  /** VIEW: `DEL` + `D`. */
  DELETE: "delete",
  /** EDIT: `PUT` + `N` for a new record, `U` for a loaded one. */
  COMMIT: "commit",
  /** EDIT: `PUT` + `H`, the whole draft. */
  HOLD: "hold",
  /** EDIT: check the screen's rules locally. */
  VALIDATE: "validate",
  /** VIEW and EDIT: back to `IDLE` (`⬆` / `Esc`). */
  RETURN: "return",
} as const;
export type CbsRecordAction = (typeof CBS_RECORD_ACTION)[keyof typeof CBS_RECORD_ACTION];

export interface RecordActionRow {
  readonly state: CbsScreenMode;
  readonly action: CbsRecordAction;
  /** The right the button needs (its record function, 1:1); `null` for a local-only button. */
  readonly right: CbsRecordFunction | null;
  /** The right instead, when the record is new (Commit inserts with `N`, updates with `U`). */
  readonly newRecordRight?: CbsRecordFunction;
  /** The function the button opens the record with (`GET` + it); only on buttons that open one. */
  readonly openFunction?: CbsOpenFunction;
  /** Disabled for the record's maker, and for a record that names no maker (as the proxy refuses). */
  readonly fourEyes?: true;
  /** Shown in the record lookup (`FIND`, `NEW_ID`) instead of the toolbar. */
  readonly inLookup?: true;
}

/**
 * Every button of a form: the state that shows it, the right that enables it, the function it
 * opens the record with, and whether Four-Eyes applies. Nothing else enables a button: the record status never does, and the core
 * answers whether the action is allowed on the record. A new button is one row here.
 */
export const RECORD_ACTIONS: readonly RecordActionRow[] = [
  {
    state: CBS_IDLE_MODE,
    action: CBS_RECORD_ACTION.AMEND,
    right: CbsRecordFunction.INSERT,
    openFunction: CbsRecordFunction.INSERT,
  },
  {
    state: CBS_IDLE_MODE,
    action: CBS_RECORD_ACTION.LOAD,
    right: CbsRecordFunction.SEE,
    openFunction: CbsRecordFunction.SEE,
  },
  {
    state: CBS_IDLE_MODE,
    action: CBS_RECORD_ACTION.FIND,
    right: CbsRecordFunction.LIST,
    openFunction: CbsRecordFunction.INSERT,
    inLookup: true,
  },
  {
    state: CBS_IDLE_MODE,
    action: CBS_RECORD_ACTION.NEW_ID,
    right: CbsRecordFunction.NEW_ID,
    inLookup: true,
  },
  {
    state: CBS_VIEW_MODE,
    action: CBS_RECORD_ACTION.EDIT,
    right: CbsRecordFunction.INSERT,
    openFunction: CbsRecordFunction.INSERT,
  },
  {
    state: CBS_VIEW_MODE,
    action: CBS_RECORD_ACTION.AUTHORIZE,
    right: CbsRecordFunction.AUTHORIZE,
    fourEyes: true,
  },
  {
    state: CBS_VIEW_MODE,
    action: CBS_RECORD_ACTION.REVERSE,
    right: CbsRecordFunction.REVERSE,
    fourEyes: true,
  },
  { state: CBS_VIEW_MODE, action: CBS_RECORD_ACTION.DELETE, right: CbsRecordFunction.DELETE },
  { state: CBS_VIEW_MODE, action: CBS_RECORD_ACTION.RETURN, right: null },
  {
    state: CBS_EDIT_MODE,
    action: CBS_RECORD_ACTION.COMMIT,
    right: CbsRecordFunction.UPDATE,
    newRecordRight: CbsRecordFunction.INSERT_ONLY,
  },
  { state: CBS_EDIT_MODE, action: CBS_RECORD_ACTION.VALIDATE, right: null },
  { state: CBS_EDIT_MODE, action: CBS_RECORD_ACTION.HOLD, right: CbsRecordFunction.HOLD },
  { state: CBS_EDIT_MODE, action: CBS_RECORD_ACTION.RETURN, right: null },
];

/** The row of an action (the first state that shows it; Return is local everywhere). */
export function recordActionRow(action: CbsRecordAction): RecordActionRow | undefined {
  return RECORD_ACTIONS.find((row) => row.action === action);
}

/** The right an action needs for this record: Commit needs `N` for a new record, `U` otherwise. */
export function recordActionRight(
  row: RecordActionRow,
  origin?: CbsRecordOrigin | null,
): CbsRecordFunction | null {
  return origin === CBS_RECORD_ORIGIN.NEW && row.newRecordRight ? row.newRecordRight : row.right;
}
