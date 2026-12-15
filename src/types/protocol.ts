/**
 * The REST core's request types, the pairs they carry, its paths and the target controls.
 */

import { CbsRecordFunction } from "./access";

/* -------------------------------------------------------------------------- */
/* 1. Wire Protocol Request Types (Verbs)                                     */
/* -------------------------------------------------------------------------- */

export const CbsRequestType = {
  /** Read: one record (`S`, `I`, `A`, `D`, `R`), a list (`L`), a new record ID (`ID`) or an inquiry search (`Q`) */
  GET: "GET",
  /** Write: save the whole record (`N`, `U`, `M`), hold it (`H`) or authorize it (`A`) */
  PUT: "PUT",
  /** Delete an unauthorized record (`D`) */
  DEL: "DEL",
  /** Reverse (`R`): a reversal on a live record, a reject on a pending copy; the core decides */
  REV: "REV",
} as const;

export type CbsRequestType = (typeof CbsRequestType)[keyof typeof CbsRequestType];

/** The writes: each carries an attempt-scoped UUIDv4 `idempotencyKey` from the browser. */
const CBS_MUTATION_REQUEST_TYPES: ReadonlySet<string> = new Set<string>([
  CbsRequestType.PUT,
  CbsRequestType.DEL,
  CbsRequestType.REV,
]);

/**
 * Returns true if the requestType is a state-changing mutation requiring idempotency.
 */
export function isCbsMutationRequest(requestType: string): boolean {
  return CBS_MUTATION_REQUEST_TYPES.has((requestType || "").trim().toUpperCase());
}

/**
 * The one table of what may be sent: each request type with the record functions it carries.
 * The proxy's pair check, the rights check and `verify:client` read it, and
 * none keeps a list of its own. A new record function is one entry here.
 */
export const CBS_REQUEST_PAIRS = {
  [CbsRequestType.GET]: [
    // Opening a record (`CBS_OPEN_FUNCTIONS`): the core returns the copy for that function
    CbsRecordFunction.SEE,
    CbsRecordFunction.INPUT,
    CbsRecordFunction.AUTHORIZE,
    CbsRecordFunction.DELETE,
    CbsRecordFunction.REVERSE,
    CbsRecordFunction.LIST,
    CbsRecordFunction.NEW_ID,
    CbsRecordFunction.QUERY,
  ],
  [CbsRequestType.PUT]: [
    CbsRecordFunction.INSERT_ONLY,
    CbsRecordFunction.UPDATE,
    CbsRecordFunction.UPSERT,
    CbsRecordFunction.HOLD,
    CbsRecordFunction.AUTHORIZE,
  ],
  [CbsRequestType.DEL]: [CbsRecordFunction.DELETE],
  [CbsRequestType.REV]: [CbsRecordFunction.REVERSE],
} as const satisfies Partial<Record<CbsRequestType, readonly CbsRecordFunction[]>>;

/** True when `CBS_REQUEST_PAIRS` lets this request type carry this record function. */
export function isAllowedPair(
  requestType?: string | null,
  recordFunction?: string | null,
): boolean {
  const type = (requestType ?? "").trim().toUpperCase();
  if (!Object.hasOwn(CBS_REQUEST_PAIRS, type)) return false;
  const functions: readonly string[] = CBS_REQUEST_PAIRS[type as keyof typeof CBS_REQUEST_PAIRS];
  return functions.includes((recordFunction ?? "").trim().toUpperCase());
}

/** The core's HTTP paths, under `CORE_URL`. */
export const CbsCorePath = {
  LOGIN: "/auth/login",
  LOGOUT: "/auth/logout",
  TRANSACTION: "/transaction",
} as const;
export type CbsCorePath = (typeof CbsCorePath)[keyof typeof CbsCorePath];

/** `queryData.listMode` of a `GET` + `L`: whole records, or record IDs only. */
export const CbsListMode = {
  RECORDS: "RECORDS",
  IDS: "IDS",
} as const;
export type CbsListMode = (typeof CbsListMode)[keyof typeof CbsListMode];

/* -------------------------------------------------------------------------- */
/* 2. Target Control Table Identifiers                                       */
/* -------------------------------------------------------------------------- */

/** The `MENU.TREE` record everyone's menu is read from (one menu for everyone, for now). */
export const CBS_MAIN_MENU_ID = "MENU.ONE";

export const CbsControlTable = {
  BRANCH: "BRANCH",
  CONTROL: "CONTROL",
  MENU: "MENU",
  MENU_TREE: "MENU.TREE",
  MODEL_DEFINITION: "MODEL.DEFINITION",
  FORM_CONFIG: "CONFIG.FORM",
  INQUIRY_CONFIG: "INQUIRY",
} as const;

export type CbsControlTable = (typeof CbsControlTable)[keyof typeof CbsControlTable];
