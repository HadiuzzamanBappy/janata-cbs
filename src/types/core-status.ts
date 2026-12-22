/**
 * The core's reply codes, in the core's own names: the word in a reply's `status`
 * (`ResponseStatus`), the code families (`StatusCategory`), one row per response code (`Status`),
 * and `coreOutcome`, the one place that says what a code means to the Workbench.
 *
 * Source: `docs/devs/CORE_CONTRACT.md` §5–6. Only the codes listed there are rows for now; the
 * rest are added from the core's `Status.java`. A code that isn't a row reads as `REFUSED` (the
 * core's message is shown); the caller logs it so it can be added here.
 */

/** `ResponseStatus`: the word in a reply's `status`. Decide by `statusCode`, never by this word. */
export const CoreResponseStatus = {
  SUCCESS: "SUCCESS",
  FAILED: "FAILED",
  PENDING: "PENDING",
  PROCESSING: "PROCESSING",
  REJECTED: "REJECTED",
  CANCELLED: "CANCELLED",
  ERROR: "ERROR",
  UNKNOWN: "UNKNOWN",
} as const;
export type CoreResponseStatus = (typeof CoreResponseStatus)[keyof typeof CoreResponseStatus];

/** `StatusCategory`: the family of a response code. Most codes are handled by their family alone. */
export const CoreStatusCategory = {
  SUCCESS: "SUCCESS",
  TRANSACTION: "TRANSACTION",
  VALIDATION: "VALIDATION",
  AUTHENTICATION: "AUTHENTICATION",
  AUTHORIZATION: "AUTHORIZATION",
  BUSINESS: "BUSINESS",
  SYSTEM: "SYSTEM",
} as const;
export type CoreStatusCategory = (typeof CoreStatusCategory)[keyof typeof CoreStatusCategory];

interface CoreStatusDefinition {
  /** The `Status` name, also the `code` of each item in the reply's `errors` */
  readonly name: string;
  /** The response code sent in the reply's `statusCode`; it is not an HTTP status */
  readonly code: number;
  /** The HTTP status the core answers with */
  readonly http: number;
  readonly category: CoreStatusCategory;
  /** What the code means (from CORE_CONTRACT), not the core's message text */
  readonly meaning: string;
}

const { SUCCESS, TRANSACTION, VALIDATION, AUTHENTICATION, AUTHORIZATION, BUSINESS, SYSTEM } =
  CoreStatusCategory;

/** `Status`: one row per response code, keyed by its name. A new core code is one row here. */
export const CoreStatus = {
  TWOZ0: { name: "TWOZ0", code: 200, http: 200, category: SUCCESS, meaning: "Done" },
  TWOZ1: {
    name: "TWOZ1",
    code: 201,
    http: 200,
    category: TRANSACTION,
    meaning: "Transaction failed",
  },
  TWOZ2: {
    name: "TWOZ2",
    code: 202,
    http: 200,
    category: TRANSACTION,
    meaning: "Same idempotency key, already successful",
  },
  /** CORE_CONTRACT names only the code ("203 duplicate key error"): the name, HTTP and category are assumed */
  TWOZ3: {
    name: "TWOZ3",
    code: 203,
    http: 200,
    category: TRANSACTION,
    meaning: "Duplicate key error",
  },
  TWOZ4: {
    name: "TWOZ4",
    code: 204,
    http: 202,
    category: TRANSACTION,
    meaning: "Same idempotency key, still in progress",
  },
  /** Not in `Status.java` on the core branch yet: HTTP 500 and `TRANSACTION` are assumed */
  TWOZ7: {
    name: "TWOZ7",
    code: 207,
    http: 500,
    category: TRANSACTION,
    meaning: "New ID provided: the typed ID is free",
  },
  FOURZ0: {
    name: "FOURZ0",
    code: 400,
    http: 400,
    category: VALIDATION,
    meaning: "Invalid request",
  },
  FOURZ1: {
    name: "FOURZ1",
    code: 401,
    http: 401,
    category: AUTHENTICATION,
    meaning: "Wrong user name or password",
  },
  FOURZ2: {
    name: "FOURZ2",
    code: 402,
    http: 401,
    category: AUTHENTICATION,
    meaning: "Token mismatch",
  },
  FOURZ3: {
    name: "FOURZ3",
    code: 403,
    http: 401,
    category: AUTHENTICATION,
    meaning: "Token expired",
  },
  /** Not "record not found": that is `FOURZ13` */
  FOURZ4: {
    name: "FOURZ4",
    code: 404,
    http: 401,
    category: AUTHENTICATION,
    meaning: "Token not valid",
  },
  FOURZ6: {
    name: "FOURZ6",
    code: 406,
    http: 400,
    category: AUTHENTICATION,
    meaning: "Bad authorization header",
  },
  FOURZ9: {
    name: "FOURZ9",
    code: 409,
    http: 400,
    category: VALIDATION,
    meaning: "A field length does not match",
  },
  FOURZ13: {
    name: "FOURZ13",
    code: 413,
    http: 404,
    category: BUSINESS,
    meaning: "Record not found",
  },
  // CORE_CONTRACT gives "400 / 422" for 416, 418 and 437 together; the HTTP of each is to confirm
  FOURZ16: { name: "FOURZ16", code: 416, http: 400, category: VALIDATION, meaning: "Body missing" },
  FOURZ17: {
    name: "FOURZ17",
    code: 417,
    http: 403,
    category: AUTHORIZATION,
    meaning: "IP not allowed",
  },
  FOURZ18: {
    name: "FOURZ18",
    code: 418,
    http: 400,
    category: VALIDATION,
    meaning: "Mandatory field empty",
  },
  FOURZ19: {
    name: "FOURZ19",
    code: 419,
    http: 403,
    category: AUTHORIZATION,
    meaning: "User disabled",
  },
  FOURZ22: {
    name: "FOURZ22",
    code: 422,
    http: 403,
    category: AUTHORIZATION,
    meaning: "No permission for the application",
  },
  FOURZ37: { name: "FOURZ37", code: 437, http: 422, category: VALIDATION, meaning: "Invalid data" },
  FIVEZ0: { name: "FIVEZ0", code: 500, http: 500, category: SYSTEM, meaning: "Internal error" },
  FIVEZ3: {
    name: "FIVEZ3",
    code: 503,
    http: 503,
    category: SYSTEM,
    meaning: "Service unavailable",
  },
} as const satisfies Record<string, CoreStatusDefinition>;

export type CoreStatus = (typeof CoreStatus)[keyof typeof CoreStatus];

const STATUS_BY_CODE: ReadonlyMap<number, CoreStatus> = new Map(
  Object.values(CoreStatus).map((status) => [status.code, status]),
);

/** The row of a response code, or `undefined` for a code that isn't a row yet. */
export function coreStatusOf(statusCode: number): CoreStatus | undefined {
  return STATUS_BY_CODE.get(statusCode);
}

/** What a reply means to the Workbench. The proxy and the screens act on this, never on a number. */
export const CoreOutcome = {
  /** Done (200), or a repeated idempotency key that already succeeded (202) */
  DONE: "DONE",
  /** The same idempotency key is still running (204): wait, then retry with the same key */
  IN_PROGRESS: "IN_PROGRESS",
  /** `GET` + `I` on a free ID (207): open a new record with that ID */
  NEW_RECORD: "NEW_RECORD",
  /** No such record (413) */
  NOT_FOUND: "NOT_FOUND",
  /** The core refused the token (`AUTHENTICATION`): end the session. On a login it is a refused sign-in */
  SESSION_ENDED: "SESSION_ENDED",
  /** Not allowed (`AUTHORIZATION`) */
  DENIED: "DENIED",
  /** The core failed or is down (`SYSTEM`): change nothing on screen */
  OUTAGE: "OUTAGE",
  /** Any other refusal, and any code that isn't a row: show the core's message */
  REFUSED: "REFUSED",
} as const;
export type CoreOutcome = (typeof CoreOutcome)[keyof typeof CoreOutcome];

/** The codes whose meaning differs from their family's. A code that should act differently is one entry. */
const OUTCOME_BY_CODE: ReadonlyMap<number, CoreOutcome> = new Map([
  [CoreStatus.TWOZ2.code, CoreOutcome.DONE],
  [CoreStatus.TWOZ4.code, CoreOutcome.IN_PROGRESS],
  [CoreStatus.TWOZ7.code, CoreOutcome.NEW_RECORD],
  [CoreStatus.FOURZ13.code, CoreOutcome.NOT_FOUND],
]);

/** What every other code means, by its family. */
const OUTCOME_BY_CATEGORY = {
  [SUCCESS]: CoreOutcome.DONE,
  [TRANSACTION]: CoreOutcome.REFUSED,
  [VALIDATION]: CoreOutcome.REFUSED,
  [AUTHENTICATION]: CoreOutcome.SESSION_ENDED,
  [AUTHORIZATION]: CoreOutcome.DENIED,
  [BUSINESS]: CoreOutcome.REFUSED,
  [SYSTEM]: CoreOutcome.OUTAGE,
} as const satisfies Record<CoreStatusCategory, CoreOutcome>;

/** What a reply's `statusCode` means: its own entry first, then its family, else `REFUSED`. */
export function coreOutcome(statusCode: number): CoreOutcome {
  const own = OUTCOME_BY_CODE.get(statusCode);
  if (own) return own;
  const status = coreStatusOf(statusCode);
  return status ? OUTCOME_BY_CATEGORY[status.category] : CoreOutcome.REFUSED;
}
