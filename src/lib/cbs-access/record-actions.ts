import {
  CBS_EDIT_MODE,
  CBS_IDLE_MODE,
  CBS_RECORD_ORIGIN,
  CBS_VIEW_MODE,
  type CbsOpenFunction,
  CbsRecordFunction,
  type CbsRecordOrigin,
  CbsRecordStatus,
  type CbsScreenMode,
} from "@/types";

/**
 * The buttons a form offers. IDLE shows its own; while a record is open (VIEW or EDIT) every
 * VIEW and EDIT button shows, each enabled only where its row allows it.
 */
export const CBS_RECORD_ACTION = {
  /** IDLE: read the record (`GET` + `S`), then `VIEW`. */
  LOAD: "load",
  /** IDLE: open the record for input (`GET` + `I`, the core locks it), then `EDIT`. */
  AMEND: "amend",
  /** IDLE: open the record to manage it (`GET` + `A`, the pending copy), then `VIEW`: verify, authorize or reject. */
  MANAGE: "manage",
  /** IDLE: the record finder (`GET` + `L`); the ID picked or typed opens with `GET` + `I`. */
  FIND: "find",
  /** IDLE: a new ID (`GET` + `ID`), then `EDIT` with a new record. */
  NEW_ID: "newId",
  /** VIEW, opened with `A` on a pending record: `PUT` + `V`, a step before Authorize on level 2 or more. */
  VERIFY: "verify",
  /** VIEW, opened with `A` on a pending (`INAU` or, once verified, `VERF`) record: `PUT` + `A`. */
  AUTHORIZE: "authorize",
  /** VIEW: `REV` + `R`: drops a pending record wherever Authorize would approve it; a live copy stays as it is. */
  REJECT: "reject",
  /** VIEW: `DEL` + `D` on a live record. VIEW and EDIT: on a held draft, by its maker only, discards the draft. */
  DELETE: "delete",
  /** EDIT: `PUT` + `N` for a new record, `U` for a loaded one. */
  COMMIT: "commit",
  /** EDIT: `PUT` + `H`, the whole draft; not on a live (`LIVE`) record. */
  HOLD: "hold",
  /** EDIT: check the screen's rules locally. */
  VALIDATE: "validate",
  /** VIEW and EDIT: back to `IDLE` (`⬆` / `Esc`). */
  RETURN: "return",
} as const;
export type CbsRecordAction = (typeof CBS_RECORD_ACTION)[keyof typeof CBS_RECORD_ACTION];

/**
 * One kind of open record a button acts on: opened with one of these functions, with one of these
 * statuses. A status the core didn't send is `LIVE`.
 */
export interface RecordActionCase {
  readonly openedWith: readonly CbsOpenFunction[];
  readonly statuses: readonly CbsRecordStatus[];
  /** Only the record's maker: discarding their own held draft */
  readonly makerOnly?: true;
}

export interface RecordActionRow {
  /** The state the button works in (it is shown in every open state, disabled outside this one) */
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
  /** The open records it acts on; without cases, any record in its state */
  readonly cases?: readonly RecordActionCase[];
  /** Statuses it is disabled on */
  readonly blockedStatuses?: readonly CbsRecordStatus[];
}

/** A record waiting for a checker, who may approve or reject it at any step. */
const WAITING_STATUSES = [CbsRecordStatus.INAU, CbsRecordStatus.VERF] as const;

/**
 * The pending record a checker verifies or authorizes. Which of the two comes next depends on the
 * record's authorization level, which only the core knows for certain, so it answers.
 */
const CHECKED_RECORD: RecordActionCase = {
  openedWith: [CbsRecordFunction.AUTHORIZE],
  statuses: WAITING_STATUSES,
};

/**
 * Every button of a form: the state it works in, the right that enables it, the function it opens
 * the record with, the open records it acts on (open function and status), the statuses it is
 * disabled on, and whether Four-Eyes applies. Rows are in toolbar order. A new button is one row
 * here. The core still answers whether the action is allowed on the record.
 */
export const RECORD_ACTIONS: readonly RecordActionRow[] = [
  {
    state: CBS_IDLE_MODE,
    action: CBS_RECORD_ACTION.AMEND,
    right: CbsRecordFunction.INPUT,
    openFunction: CbsRecordFunction.INPUT,
  },
  {
    state: CBS_IDLE_MODE,
    action: CBS_RECORD_ACTION.LOAD,
    right: CbsRecordFunction.SEE,
    openFunction: CbsRecordFunction.SEE,
  },
  {
    state: CBS_IDLE_MODE,
    action: CBS_RECORD_ACTION.MANAGE,
    right: CbsRecordFunction.AUTHORIZE,
    openFunction: CbsRecordFunction.AUTHORIZE,
  },
  {
    state: CBS_IDLE_MODE,
    action: CBS_RECORD_ACTION.FIND,
    right: CbsRecordFunction.LIST,
    openFunction: CbsRecordFunction.INPUT,
    inLookup: true,
  },
  {
    state: CBS_IDLE_MODE,
    action: CBS_RECORD_ACTION.NEW_ID,
    right: CbsRecordFunction.NEW_ID,
    inLookup: true,
  },
  {
    state: CBS_EDIT_MODE,
    action: CBS_RECORD_ACTION.COMMIT,
    right: CbsRecordFunction.UPDATE,
    newRecordRight: CbsRecordFunction.INSERT_ONLY,
  },
  { state: CBS_EDIT_MODE, action: CBS_RECORD_ACTION.VALIDATE, right: null },
  {
    state: CBS_EDIT_MODE,
    action: CBS_RECORD_ACTION.HOLD,
    right: CbsRecordFunction.HOLD,
    blockedStatuses: [CbsRecordStatus.LIVE],
  },
  {
    state: CBS_VIEW_MODE,
    action: CBS_RECORD_ACTION.DELETE,
    right: CbsRecordFunction.DELETE,
    cases: [
      {
        openedWith: [CbsRecordFunction.SEE, CbsRecordFunction.DELETE],
        statuses: [CbsRecordStatus.LIVE],
      },
      {
        openedWith: [CbsRecordFunction.SEE, CbsRecordFunction.DELETE, CbsRecordFunction.AUTHORIZE],
        statuses: [CbsRecordStatus.IHLD],
        makerOnly: true,
      },
    ],
  },
  {
    // A held draft opens in EDIT, so its maker discards it there too
    state: CBS_EDIT_MODE,
    action: CBS_RECORD_ACTION.DELETE,
    right: CbsRecordFunction.DELETE,
    cases: [
      {
        openedWith: [CbsRecordFunction.INPUT],
        statuses: [CbsRecordStatus.IHLD],
        makerOnly: true,
      },
    ],
  },
  {
    state: CBS_VIEW_MODE,
    action: CBS_RECORD_ACTION.VERIFY,
    right: CbsRecordFunction.VERIFY,
    fourEyes: true,
    cases: [CHECKED_RECORD],
  },
  {
    state: CBS_VIEW_MODE,
    action: CBS_RECORD_ACTION.AUTHORIZE,
    right: CbsRecordFunction.AUTHORIZE,
    fourEyes: true,
    cases: [CHECKED_RECORD],
  },
  {
    state: CBS_VIEW_MODE,
    action: CBS_RECORD_ACTION.REJECT,
    right: CbsRecordFunction.REVERSE,
    fourEyes: true,
    cases: [
      {
        openedWith: [CbsRecordFunction.AUTHORIZE, CbsRecordFunction.REVERSE],
        statuses: WAITING_STATUSES,
      },
    ],
  },
  { state: CBS_VIEW_MODE, action: CBS_RECORD_ACTION.RETURN, right: null },
  { state: CBS_EDIT_MODE, action: CBS_RECORD_ACTION.RETURN, right: null },
];

/** The row of an action: the one for `mode` when given (Return and Delete have one per open state), else the first. */
export function recordActionRow(
  action: CbsRecordAction,
  mode?: CbsScreenMode,
): RecordActionRow | undefined {
  return (
    RECORD_ACTIONS.find((row) => row.action === action && row.state === mode) ??
    RECORD_ACTIONS.find((row) => row.action === action)
  );
}

/** The states whose buttons show in `mode`: IDLE its own, an open record every VIEW and EDIT one. */
export function shownStates(mode: CbsScreenMode): readonly CbsScreenMode[] {
  return mode === CBS_IDLE_MODE ? [CBS_IDLE_MODE] : [CBS_VIEW_MODE, CBS_EDIT_MODE];
}

/** The right an action needs for this record: Commit needs `N` for a new record, `U` otherwise. */
export function recordActionRight(
  row: RecordActionRow,
  origin?: CbsRecordOrigin | null,
): CbsRecordFunction | null {
  return origin === CBS_RECORD_ORIGIN.NEW && row.newRecordRight ? row.newRecordRight : row.right;
}
