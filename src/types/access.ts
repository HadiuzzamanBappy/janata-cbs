/**
 * Record functions (RIDASHL) and the user rights that allow them, one right per function.
 */

/**
 * The record functions the app sends, one per request (`CBS_REQUEST_PAIRS`). Each is also the
 * user right that allows it, 1:1.
 */
export const CbsRecordFunction = {
  /** Open a record to view it */
  SEE: "S",
  /** Open a record to edit it; the core locks it and returns the copy to edit (the maker) */
  INPUT: "I",
  /** Delete a live record, or discard one's own held draft */
  DELETE: "D",
  /** Authorize a pending record (the checker, never its maker) */
  AUTHORIZE: "A",
  /** Verify a pending record: a step before Authorize on an authorization level of 2 or more */
  VERIFY: "V",
  /** Reject a pending record (the core's name for `R` is reverse) */
  REVERSE: "R",
  /** Save a draft to finish later */
  HOLD: "H",
  /** List records */
  LIST: "L",
  /** Get a new record ID from the core */
  NEW_ID: "ID",
  /** Run an inquiry search */
  QUERY: "Q",
  /** Save a new record; fails if it exists */
  INSERT_ONLY: "N",
  /** Save changes to an existing record */
  UPDATE: "U",
  /** Save a record, new or existing */
  UPSERT: "M",
} as const;

export type CbsRecordFunction = (typeof CbsRecordFunction)[keyof typeof CbsRecordFunction];

/**
 * The functions a record is opened with (`GET` + one of these). The core returns the copy for
 * that function: `I` the copy to edit (locked), `A` the copy to authorize, and so on.
 */
export const CBS_OPEN_FUNCTIONS = [
  CbsRecordFunction.SEE,
  CbsRecordFunction.INPUT,
  CbsRecordFunction.AUTHORIZE,
  CbsRecordFunction.DELETE,
  CbsRecordFunction.REVERSE,
] as const;
export type CbsOpenFunction = (typeof CBS_OPEN_FUNCTIONS)[number];

/**
 * The letters a typed command accepts (`CUSTOMER I 123`). `S`, `I`, `A`, `D` and `R` open the
 * record with that function; `H` and `L` open it for viewing (`openFunctionOfLetter`). `ID`,
 * `Q`, `N`, `U`, `M` and `V` are sent by the app only, never typed.
 */
export const CBS_COMMAND_LETTERS = [
  CbsRecordFunction.SEE,
  CbsRecordFunction.INPUT,
  CbsRecordFunction.DELETE,
  CbsRecordFunction.AUTHORIZE,
  CbsRecordFunction.REVERSE,
  CbsRecordFunction.HOLD,
  CbsRecordFunction.LIST,
] as const;
export type CbsCommandLetter = (typeof CBS_COMMAND_LETTERS)[number];

/** Whether a token (already upper-cased) is one of the letters a typed command accepts. */
export function isCbsCommandLetter(token: string): token is CbsCommandLetter {
  return (CBS_COMMAND_LETTERS as readonly string[]).includes(token);
}

/** The function a typed letter opens the record with: its own when it is one, otherwise `S`. */
export function openFunctionOfLetter(letter?: string | null): CbsOpenFunction {
  const code = (letter ?? "").trim().toUpperCase();
  return (CBS_OPEN_FUNCTIONS as readonly string[]).includes(code)
    ? (code as CbsOpenFunction)
    : CbsRecordFunction.SEE;
}

/** Every user gets every right until the login reply sends rights; replace this one line then. */
export const DEFAULT_ACCESSIBILITY: readonly CbsRecordFunction[] = Object.values(CbsRecordFunction);

interface CbsFunctionDefinition {
  readonly code: CbsCommandLetter;
  readonly label: string;
  readonly description: string;
}

/** Label and hint for each command letter, shown in the command search and permission errors. */
export const CBS_FUNCTION_DEFINITIONS = {
  [CbsRecordFunction.SEE]: {
    code: CbsRecordFunction.SEE,
    label: "See / View",
    description: "Open for viewing",
  },
  [CbsRecordFunction.INPUT]: {
    code: CbsRecordFunction.INPUT,
    label: "Input",
    description: "Open for editing",
  },
  [CbsRecordFunction.DELETE]: {
    code: CbsRecordFunction.DELETE,
    label: "Delete",
    description: "Open to delete",
  },
  [CbsRecordFunction.AUTHORIZE]: {
    code: CbsRecordFunction.AUTHORIZE,
    label: "Authorize",
    description: "Open to authorize",
  },
  [CbsRecordFunction.REVERSE]: {
    code: CbsRecordFunction.REVERSE,
    label: "Reject",
    description: "Open to reject",
  },
  [CbsRecordFunction.HOLD]: {
    code: CbsRecordFunction.HOLD,
    label: "Hold / Park",
    description: "Open for viewing",
  },
  [CbsRecordFunction.LIST]: {
    code: CbsRecordFunction.LIST,
    label: "List / Directory",
    description: "Open for viewing",
  },
} as const satisfies Record<CbsCommandLetter, CbsFunctionDefinition>;

/**
 * What access checks know about the signed-in user: the ID (for Four-Eyes), whether the
 * command line is allowed, and the rights (`accessibility`, record function letters) and roles.
 */
export interface CbsUserSecurityContext {
  readonly userId?: string;
  readonly commandLine?: boolean;
  readonly accessibility?: readonly string[];
  readonly userRole?: readonly string[];
}
