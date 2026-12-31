/**
 * The REST core's request types, the pairs they carry, its paths and the target controls.
 */

import { CbsRecordFunction } from "./access";

/** The request type of every core request; the record function says what it does. */
export const CbsRequestType = {
  /** Read: one record (`S`, `I`, `A`, `D`, `R`), a list (`L`), a new record ID (`ID`) or an inquiry search (`Q`) */
  GET: "GET",
  /** Write: save the whole record (`N`, `U`, `M`), hold it (`H`), verify it (`V`) or authorize it (`A`) */
  PUT: "PUT",
  /** Delete (`D`) a record, or discard one's own held draft; the core picks the copy */
  DEL: "DEL",
  /** Reverse (`R`): the app sends it to reject a pending copy */
  REV: "REV",
} as const;

export type CbsRequestType = (typeof CbsRequestType)[keyof typeof CbsRequestType];

/** The writes: each carries an attempt-scoped UUIDv4 `idempotencyKey` from the browser. */
const CBS_MUTATION_REQUEST_TYPES: ReadonlySet<string> = new Set<string>([
  CbsRequestType.PUT,
  CbsRequestType.DEL,
  CbsRequestType.REV,
]);

/** Whether a request type is a write (`PUT`, `DEL`, `REV`), so it needs an idempotency key. */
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
    CbsRecordFunction.VERIFY,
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

/** Which copy of a record the core reads (`association`); a write never names one. */
export const CbsAssociation = {
  LIVE: "LIVE",
  /** The unauthorized copy */
  UNA: "UNA",
} as const;
export type CbsAssociation = (typeof CbsAssociation)[keyof typeof CbsAssociation];

/** The `MENU.MGT` record everyone's menu is read from (one menu for everyone, for now). */
export const CBS_MAIN_MENU_ID = "ADMIN";

/** The core's system tables the app reads and writes by name (the request's control). */
export const CbsControlTable = {
  BRANCH: "BRANCH",
  CONTROL: "CONTROL",
  MENU: "MENU.ENTRY",
  MENU_TREE: "MENU.MGT",
  MODEL_DEFINITION: "MODEL.SCHEMA",
  FORM_CONFIG: "FORM.SCHEMA",
  INQUIRY_CONFIG: "INQUIRY.SCHEMA",
} as const;

export type CbsControlTable = (typeof CbsControlTable)[keyof typeof CbsControlTable];
