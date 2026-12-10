/**
 * Canonical CBS Maker-Checker & RIDASHL Access Control Types
 */

/* -------------------------------------------------------------------------- */
/* 1. Canonical CBS Function Codes (RIDASHL)                                  */
/* -------------------------------------------------------------------------- */

/**
 * The record functions the app sends, one per request (`CBS_REQUEST_PAIRS`). Each is also the
 * user right that allows it, 1:1.
 */
export const CbsRecordFunction = {
  SEE: "S",
  DELETE: "D",
  AUTHORIZE: "A",
  REVERSE: "R",
  HOLD: "H",
  LIST: "L",
  NEW_ID: "ID",
  QUERY: "Q",
  INSERT_ONLY: "N",
  UPDATE: "U",
  UPSERT: "M",
} as const;

export type CbsRecordFunction = (typeof CbsRecordFunction)[keyof typeof CbsRecordFunction];

/** The command letter that asks to open a record for editing (`CUSTOMER I 123`). Never sent. */
export const CBS_EDIT_LETTER = "I" as const;

/**
 * The letters a typed command accepts (`CUSTOMER I 123`). Every letter opens the record, which
 * needs the `S` right: `I` asks for `EDIT`, the rest open `VIEW`. `ID`, `Q`, `N`, `U` and `M`
 * are sent by the app only, never typed.
 */
export const CBS_FUNCTION_CODES = [
  CbsRecordFunction.SEE,
  CBS_EDIT_LETTER,
  CbsRecordFunction.DELETE,
  CbsRecordFunction.AUTHORIZE,
  CbsRecordFunction.REVERSE,
  CbsRecordFunction.HOLD,
  CbsRecordFunction.LIST,
] as const;
export type CbsCommandLetter = (typeof CBS_FUNCTION_CODES)[number];

/** Every user gets every right until the login reply sends rights; replace this one line then. */
export const DEFAULT_ACCESSIBILITY: readonly CbsRecordFunction[] = Object.values(CbsRecordFunction);

interface CbsFunctionDefinition {
  readonly code: CbsCommandLetter;
  readonly label: string;
  readonly description: string;
}

export const CBS_FUNCTION_DEFINITIONS = {
  [CbsRecordFunction.SEE]: {
    code: CbsRecordFunction.SEE,
    label: "See / View",
    description: "Open for viewing",
  },
  [CBS_EDIT_LETTER]: {
    code: CBS_EDIT_LETTER,
    label: "Insert / Update",
    description: "Open for editing",
  },
  [CbsRecordFunction.DELETE]: {
    code: CbsRecordFunction.DELETE,
    label: "Delete",
    description: "Open for viewing",
  },
  [CbsRecordFunction.AUTHORIZE]: {
    code: CbsRecordFunction.AUTHORIZE,
    label: "Authorize",
    description: "Open for viewing",
  },
  [CbsRecordFunction.REVERSE]: {
    code: CbsRecordFunction.REVERSE,
    label: "Reverse",
    description: "Open for viewing",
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

/* -------------------------------------------------------------------------- */
/* 2. Canonical User Security Context                                         */
/* -------------------------------------------------------------------------- */

export interface CbsUserSecurityContext {
  readonly userId?: string;
  readonly commandLine?: boolean;
  readonly accessibility?: readonly string[];
  readonly userRole?: readonly string[];
  readonly userGroup?: readonly string[];
}
