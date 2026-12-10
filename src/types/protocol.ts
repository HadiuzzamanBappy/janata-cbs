/**
 * Canonical CBS Wire Protocol Verbs & Target Controls
 * Official specification from CORE TECHNICAL DOCUMENTATION V1.0.1 (pp. 32-33).
 */

import { CbsRecordFunction } from "./access";

/* -------------------------------------------------------------------------- */
/* 1. Wire Protocol Request Types (Verbs)                                     */
/* -------------------------------------------------------------------------- */

export const CbsRequestType = {
  // --- Core CRUD & Lifecycle Verbs ---
  /** Write ('PUT'): save the whole record (`N`, `U`, `M`), hold it (`H`) or authorize it (`A`) */
  PUT: "PUT",
  /** Read ('GET'): one record (`S`), a list (`L`), a new record ID (`ID`) or an inquiry search (`Q`) */
  GET: "GET",
  /** Delete ('DEL') an unauthorized record (`D`) */
  DEL: "DEL",
  /** Authorize a record ('AUT') */
  AUT: "AUT",
  /** Reverse ('REV', `R`): a reversal on a live record, a reject on a pending copy; the core decides */
  REV: "REV",
  /** Reverse from history ('TRV') */
  TRV: "TRV",

  // --- Record Query & Listing Verbs ---
  /** Get list of records ('GRL') */
  GRL: "GRL",
  /** Get record Id list (all) ('RIL') */
  RIL: "RIL",
  /** Get new record Id ('GNI') */
  GNI: "GNI",
  /** Get record by view ('GRV') */
  GRV: "GRV",
  /** Get by Custom Query (max 2000) ('GCQ') */
  GCQ: "GCQ",
  /** Get generated report list ('GGL') */
  GGL: "GGL",
  /** Search by recordId / wildcard ('SBI') */
  SBI: "SBI",
  /** Get from materialize view ('GMV') */
  GMV: "GMV",
  /** Refresh materialize view ('RMV') */
  RMV: "RMV",

  // --- Model & Form Config Verbs ---
  /** Get model definition ('GMC') */
  GMC: "GMC",
  /** Save model definition ('SMC') */
  SMC: "SMC",
  /** Authorize model definition ('AMC') */
  AMC: "AMC",
  /** Save form config ('SFC') */
  SFC: "SFC",
  /** Get form control that is form (version) and model definition ('GFC') */
  GFC: "GFC",

  // --- Menu & Tree Relation Verbs ---
  /** Get User Menu ('GUM') */
  GUM: "GUM",
  /** Get child menu ('GCM') */
  GCM: "GCM",
  /** Save menu relation ('SMR') */
  SMR: "SMR",
  /** Delete tree relation ('DTR') */
  DTR: "DTR",

  // --- Financial Transaction Verbs ---
  /** Account Transfer Transaction ('ATT') */
  ATT: "ATT",
  /** Cash Transfer Transaction ('CTT') */
  CTT: "CTT",
  /** Automated Fund Transfer ('AFT') */
  AFT: "AFT",

  // --- Security & Session Verbs ---
  /** User login ('ULI') */
  ULI: "ULI",
  /** User log out ('ULO') */
  ULO: "ULO",
  /** Authorize a user ('UAU') */
  UAU: "UAU",
  /** Change password ('CPW') */
  CPW: "CPW",
  /** Get Password reset record ('GRR') */
  GRR: "GRR",
  /** Change Sign-On / User Name ('CUN') */
  CUN: "CUN",

  // --- Runtime Query & Hold Verbs ---
  /** Hold draft status / queue ('HLD') */
  HLD: "HLD",
  /** Inquiry execution ('INQ') */
  INQ: "INQ",
} as const;

export type CbsRequestType = (typeof CbsRequestType)[keyof typeof CbsRequestType];

/**
 * State-changing CBS wire request verbs that strictly require an attempt-scoped
 * UUIDv4 idempotencyKey from the client origin.
 */
const CBS_MUTATION_REQUEST_TYPES: ReadonlySet<string> = new Set<string>([
  CbsRequestType.PUT,
  CbsRequestType.DEL,
  CbsRequestType.AUT,
  CbsRequestType.REV,
  CbsRequestType.TRV,
  CbsRequestType.HLD,
  CbsRequestType.SMC,
  CbsRequestType.AMC,
  CbsRequestType.SFC,
  CbsRequestType.SMR,
  CbsRequestType.DTR,
  CbsRequestType.ATT,
  CbsRequestType.CTT,
  CbsRequestType.AFT,
  CbsRequestType.CPW,
  CbsRequestType.CUN,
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
    CbsRecordFunction.INSERT,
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
  MODEL_CONFIG: "MODEL.CONFIG",
  FORM_CONFIG: "CONFIG.FORM",
  INQUIRY_CONFIG: "INQUIRY",
} as const;

export type CbsControlTable = (typeof CbsControlTable)[keyof typeof CbsControlTable];
