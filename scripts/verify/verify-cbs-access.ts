/**
 * CBS ACCESS CONTROL & RIDASHL DOMAIN VERIFICATION
 *
 * Validates domain security, Four-Eyes Maker-Checker compliance,
 * and record lifecycle action gating:
 *
 * 1. One right per record function (no mapping; 'I' opens a record for input)
 * 2. RECORD_ACTIONS row by row: each button enabled by its right on the record it acts on (Commit: N new, U loaded)
 * 3. Four-Eyes: the maker and a record with no maker can't authorize or reject; only the maker of a
 *    held draft discards it; the open record (function, status) and the state enable each button; Hold
 *    works on a new record; with no record loaded only Return does
 * 4. The record status the panel shows (resolveRecordStatus)
 * 5. Only EDIT unlocks fields (isRecordEditable, isReadOnly)
 * 6. hasAccessibilityRight Predicate Helper
 * 11. The proxy's rights gate (verifyUserRecordAccess)
 * 12. Server-side Four-Eyes (verifyFourEyes, one GET + A read) and the record a save forwards without its audit (withoutClientAudit)
 *
 * Usage:
 *   pnpm tsx scripts/verify/verify-cbs-access.ts
 */

import {
  CBS_RECORD_ACTION,
  DRAFT_OWNER_REASON,
  evaluateCbsAccess,
  FOUR_EYES_REASON,
  hasAccessibilityRight,
  isAuthorizeRequest,
  isRecordEditable,
  isReverseRequest,
  NO_MAKER_REASON,
  RECORD_ACTIONS,
  recordActionRight,
  recordActionRow,
  resolveRecordStatus,
  verifyUserRecordAccess,
} from "@/lib/cbs-access";
import { buildCoreReply, type CoreContext, type CoreRequest } from "@/lib/data-schemas";
import {
  CBS_EDIT_MODE,
  CBS_IDLE_MODE,
  CBS_RECORD_ORIGIN,
  CBS_REQUEST_PAIRS,
  CBS_SCREEN_MODES,
  CBS_VIEW_MODE,
  CbsControlTable,
  type CbsOpenFunction,
  CbsRecordFunction,
  type CbsRecordOrigin,
  CbsRecordStatus,
  type CbsScreenMode,
  CoreStatus,
} from "@/types";
import type { StoredRecordLoader } from "../../src/app/api/_lib/record-guards";

interface TestCase {
  title: string;
  input: unknown;
  output: unknown;
  passed: boolean;
  error?: string;
}

const testCases: TestCase[] = [];

function recordTest(
  title: string,
  input: unknown,
  output: unknown,
  condition: boolean,
  error?: string,
) {
  testCases.push({ title, input, output, passed: condition, error });
  const statusTag = condition ? "\x1b[32m✔ [PASS]\x1b[0m" : "\x1b[31m✖ [FAIL]\x1b[0m";
  console.log(`\n${statusTag} ${title}`);
  console.log(`       Input  : ${typeof input === "string" ? input : JSON.stringify(input)}`);
  console.log(`       Output : ${typeof output === "string" ? output : JSON.stringify(output)}`);
  if (!condition && error) {
    console.error(`       Error  : ${error}`);
  }
}

console.log("================================================================================");
console.log("             CBS ACCESS CONTROL & RIDASHL VERIFICATION                          ");
console.log("================================================================================");
console.log(" Architecture : Banking Security & Entitlement Engine (@/lib/cbs-access)");
console.log(" Pattern      : Single Unique Test per Access Rule with Visible Security IO");
console.log("================================================================================");

// --- 1. One right per record function (no mapping, no 'I' right) ---
console.log("\n── 1. One Right per Record Function ──");
const allRights = Object.values(CbsRecordFunction);
const rightCases = Object.fromEntries(
  allRights.map((code) => [
    code,
    {
      alone: evaluateCbsAccess({ grantedRights: [code] }).hasFunctionRight(code),
      others: allRights
        .filter((other) => other !== code)
        .some((other) => evaluateCbsAccess({ grantedRights: [code] }).hasFunctionRight(other)),
    },
  ]),
);
recordTest(
  "1.1 Each record function is its own right, 'I' (open for input) included: granted alone it allows itself and nothing else",
  allRights,
  rightCases,
  Object.values(rightCases).every((c) => c.alone && !c.others) &&
    allRights.includes(CbsRecordFunction.INPUT),
);

// --- 2. RECORD_ACTIONS, row by row: each button is enabled by its right on the record it acts on ---
console.log("\n── 2. RECORD_ACTIONS Row by Row ──");
const rowCases = RECORD_ACTIONS.map((row) => {
  const right = recordActionRight(row, CBS_RECORD_ORIGIN.LOADED);
  /** The first open record the row acts on, in its own state (a pending one for a row without cases) */
  const onItsRecord = {
    userId: "CHECKER",
    recordInputter: row.cases?.[0]?.makerOnly ? "CHECKER" : "MAKER",
    recordOrigin: CBS_RECORD_ORIGIN.LOADED,
    mode: row.state,
    openFunction: row.cases?.[0]?.openedWith[0],
    recordStatus: row.cases?.[0]?.statuses[0] ?? CbsRecordStatus.INAU,
  };
  const withRight = evaluateCbsAccess({ ...onItsRecord, grantedRights: right ? [right] : [] });
  const without = evaluateCbsAccess({
    ...onItsRecord,
    grantedRights: allRights.filter((code) => code !== right),
  });
  return {
    row: `${row.state} ${row.action}`,
    right,
    enabledWithRight: withRight.can(row.action),
    enabledWithout: without.can(row.action),
    reasonWithout: without.getDisableReason(row.action),
  };
});
recordTest(
  "2.1 A row with a right is enabled on the record it acts on with that right alone and disabled without it (the reason names the right); a local row (Validate, Return) is always enabled",
  RECORD_ACTIONS.map((row) => `${row.state} ${row.action}`),
  rowCases,
  rowCases.every((c) =>
    c.right
      ? c.enabledWithRight && !c.enabledWithout && (c.reasonWithout ?? "").includes(`'${c.right}'`)
      : c.enabledWithRight && c.enabledWithout,
  ),
);

const idleEdit = recordActionRow(CBS_RECORD_ACTION.AMEND);
const idleLoad = recordActionRow(CBS_RECORD_ACTION.LOAD);
const viewReturn = RECORD_ACTIONS.find(
  (row) => row.state === CBS_VIEW_MODE && row.action === CBS_RECORD_ACTION.RETURN,
);
const find = recordActionRow(CBS_RECORD_ACTION.FIND);
const openers = Object.fromEntries(
  RECORD_ACTIONS.filter((row) => row.openFunction).map((row) => [row.action, row.openFunction]),
);
recordTest(
  "2.2 Edit is an IDLE button only: it needs 'I' and opens with GET + I; Load needs 'S' and opens with GET + S; Manage needs 'A' and opens with GET + A; Find opens the picked ID with GET + I; no other row opens a record; VIEW offers Return",
  "RECORD_ACTIONS",
  {
    idleEditRight: idleEdit?.right,
    editRows: RECORD_ACTIONS.filter((row) => row.action === CBS_RECORD_ACTION.AMEND).length,
    loadRight: idleLoad?.right,
    openers,
    viewReturn: Boolean(viewReturn),
  },
  idleEdit?.state === CBS_IDLE_MODE &&
    idleEdit.right === CbsRecordFunction.INPUT &&
    RECORD_ACTIONS.filter((row) => row.action === CBS_RECORD_ACTION.AMEND).length === 1 &&
    idleLoad?.right === CbsRecordFunction.SEE &&
    JSON.stringify(openers) ===
      JSON.stringify({
        [CBS_RECORD_ACTION.AMEND]: CbsRecordFunction.INPUT,
        [CBS_RECORD_ACTION.LOAD]: CbsRecordFunction.SEE,
        [CBS_RECORD_ACTION.MANAGE]: CbsRecordFunction.AUTHORIZE,
        [CBS_RECORD_ACTION.FIND]: CbsRecordFunction.INPUT,
      }) &&
    find?.openFunction === CbsRecordFunction.INPUT &&
    Boolean(viewReturn),
);

const commitRow = recordActionRow(CBS_RECORD_ACTION.COMMIT);
const commitNew = commitRow ? recordActionRight(commitRow, CBS_RECORD_ORIGIN.NEW) : null;
const commitLoaded = commitRow ? recordActionRight(commitRow, CBS_RECORD_ORIGIN.LOADED) : null;
const commitAccess = (origin: CbsRecordOrigin, rights: CbsRecordFunction[]) =>
  evaluateCbsAccess({ recordOrigin: origin, mode: CBS_EDIT_MODE, grantedRights: rights }).can(
    CBS_RECORD_ACTION.COMMIT,
  );
const commitCases = {
  newWithN: commitAccess(CBS_RECORD_ORIGIN.NEW, [CbsRecordFunction.INSERT_ONLY]),
  newWithU: commitAccess(CBS_RECORD_ORIGIN.NEW, [CbsRecordFunction.UPDATE]),
  loadedWithU: commitAccess(CBS_RECORD_ORIGIN.LOADED, [CbsRecordFunction.UPDATE]),
  loadedWithN: commitAccess(CBS_RECORD_ORIGIN.LOADED, [CbsRecordFunction.INSERT_ONLY]),
};
recordTest(
  "2.3 Commit needs 'N' for a new record and 'U' for a loaded one",
  { commitNew, commitLoaded },
  commitCases,
  commitNew === CbsRecordFunction.INSERT_ONLY &&
    commitLoaded === CbsRecordFunction.UPDATE &&
    commitCases.newWithN &&
    !commitCases.newWithU &&
    commitCases.loadedWithU &&
    !commitCases.loadedWithN,
);

const sentFunctions = new Set(
  RECORD_ACTIONS.flatMap((row) => [row.right, row.newRecordRight]).filter(
    (code): code is CbsRecordFunction => Boolean(code),
  ),
);
const unpaired = [...sentFunctions].filter(
  (code) =>
    !Object.values(CBS_REQUEST_PAIRS).some((codes) => (codes as readonly string[]).includes(code)),
);
recordTest(
  "2.4 Every right a button needs is a record function some request pair sends",
  [...sentFunctions],
  { unpaired },
  unpaired.length === 0,
);

// --- 3. Four-Eyes: the maker never authorizes or rejects; a record with no maker can't be ---
console.log("\n── 3. Four-Eyes Maker-Checker ──");
/** A pending record opened with 'A', as a user with every right */
const viewAs = (userId: string, recordInputter?: string) =>
  evaluateCbsAccess({
    userId,
    recordInputter,
    recordOrigin: CBS_RECORD_ORIGIN.LOADED,
    recordStatus: CbsRecordStatus.INAU,
    openFunction: CbsRecordFunction.AUTHORIZE,
    mode: CBS_VIEW_MODE,
    grantedRights: allRights,
  });
const maker = viewAs(" teller01 ", "TELLER01");
const checker = viewAs("TELLER02", "TELLER01");
const noMaker = viewAs("TELLER02", "");
recordTest(
  "3.1 On a pending record opened with 'A', the maker (case and spaces ignored) gets Authorize and Reject disabled with the Four-Eyes reason, and Delete too: a pending record is never deleted",
  '{ userId: " teller01 ", recordInputter: "TELLER01" }',
  {
    isFourEyesViolation: maker.isFourEyesViolation,
    authorize: maker.getDisableReason(CBS_RECORD_ACTION.AUTHORIZE),
    reject: maker.getDisableReason(CBS_RECORD_ACTION.REJECT),
    delete: maker.getDisableReason(CBS_RECORD_ACTION.DELETE),
  },
  maker.isFourEyesViolation &&
    maker.getDisableReason(CBS_RECORD_ACTION.AUTHORIZE) === FOUR_EYES_REASON &&
    maker.getDisableReason(CBS_RECORD_ACTION.REJECT) === FOUR_EYES_REASON &&
    (maker.getDisableReason(CBS_RECORD_ACTION.DELETE) ?? "").includes("Record status is 'INAU'"),
);
recordTest(
  "3.2 A record that names no maker gets Authorize and Reject disabled with the reason; another user may authorize or reject a record with a maker, but not delete it",
  "recordInputter: '' vs 'TELLER01' (as TELLER02)",
  {
    noMakerAuthorize: noMaker.getDisableReason(CBS_RECORD_ACTION.AUTHORIZE),
    noMakerReject: noMaker.getDisableReason(CBS_RECORD_ACTION.REJECT),
    checkerAuthorize: checker.can(CBS_RECORD_ACTION.AUTHORIZE),
    checkerReject: checker.can(CBS_RECORD_ACTION.REJECT),
    checkerDelete: checker.getDisableReason(CBS_RECORD_ACTION.DELETE),
  },
  noMaker.getDisableReason(CBS_RECORD_ACTION.AUTHORIZE) === NO_MAKER_REASON &&
    noMaker.getDisableReason(CBS_RECORD_ACTION.REJECT) === NO_MAKER_REASON &&
    checker.can(CBS_RECORD_ACTION.AUTHORIZE) &&
    checker.can(CBS_RECORD_ACTION.REJECT) &&
    !checker.can(CBS_RECORD_ACTION.DELETE),
);
recordTest(
  "3.3 A missing right is named before Four-Eyes: the maker without 'A' is told about the right",
  "maker, grantedRights without A",
  {
    reason: evaluateCbsAccess({
      userId: "TELLER01",
      recordInputter: "TELLER01",
      mode: CBS_VIEW_MODE,
      grantedRights: [CbsRecordFunction.SEE],
    }).getDisableReason(CBS_RECORD_ACTION.AUTHORIZE),
  },
  (
    evaluateCbsAccess({
      userId: "TELLER01",
      recordInputter: "TELLER01",
      mode: CBS_VIEW_MODE,
      grantedRights: [CbsRecordFunction.SEE],
    }).getDisableReason(CBS_RECORD_ACTION.AUTHORIZE) ?? ""
  ).includes("Missing 'A'"),
);

/** A checker's VIEW of a record opened with `openFunction`, with the status the core sent (none is LIVE) */
const opened = (
  openFunction: CbsOpenFunction,
  recordStatus?: string,
  mode: CbsScreenMode = CBS_VIEW_MODE,
) =>
  evaluateCbsAccess({
    userId: "CHECKER",
    recordInputter: "MAKER",
    recordOrigin: CBS_RECORD_ORIGIN.LOADED,
    recordStatus,
    openFunction,
    mode,
    grantedRights: allRights,
  });
const { AUTHORIZE: A, REVERSE: R, DELETE: D, SEE: S, INPUT: I } = CbsRecordFunction;
const { INAU, LIVE, IHLD, VERF } = CbsRecordStatus;
const authorizeCases = {
  aPending: opened(A, INAU).can(CBS_RECORD_ACTION.AUTHORIZE),
  aNoStatus: opened(A).getDisableReason(CBS_RECORD_ACTION.AUTHORIZE),
  aLive: opened(A, LIVE).getDisableReason(CBS_RECORD_ACTION.AUTHORIZE),
  aVerifying: opened(A, VERF).can(CBS_RECORD_ACTION.AUTHORIZE),
  seePending: opened(S, INAU).getDisableReason(CBS_RECORD_ACTION.AUTHORIZE),
};
recordTest(
  "3.4 Authorize only on a record opened with 'A' that is pending 'INAU' or in verification 'VERF'; a missing status is LIVE, as the core reads it, and a status that doesn't match is named",
  "opened with A / S, status INAU / none / LIVE / VERF",
  authorizeCases,
  authorizeCases.aPending &&
    (authorizeCases.aNoStatus ?? "").includes("Record status is 'LIVE'") &&
    (authorizeCases.aLive ?? "").includes("Record status is 'LIVE'") &&
    authorizeCases.aVerifying &&
    (authorizeCases.seePending ?? "").includes("opened with 'A'"),
);
const rejectCases = {
  rLive: opened(R, LIVE).can(CBS_RECORD_ACTION.REJECT),
  aLive: opened(A, LIVE).can(CBS_RECORD_ACTION.REJECT),
  aHeld: opened(A, IHLD).can(CBS_RECORD_ACTION.REJECT),
  seePending: opened(S, INAU).can(CBS_RECORD_ACTION.REJECT),
  rPending: opened(R, INAU).can(CBS_RECORD_ACTION.REJECT),
};
/** On a record opened with 'A', Reject is enabled exactly where Authorize is */
const pairedWithAuthorize = Object.values(CbsRecordStatus).every(
  (status) =>
    opened(A, status).can(CBS_RECORD_ACTION.REJECT) ===
    opened(A, status).can(CBS_RECORD_ACTION.AUTHORIZE),
);
const rejectVerified = opened(A, VERF).can(CBS_RECORD_ACTION.REJECT);
recordTest(
  "3.5 Reject works wherever Authorize does, on a verified 'VERF' record too, and on a pending one opened with 'R'; never on a LIVE or held one",
  "opened with A (every status) / R (LIVE, INAU) / S",
  { ...rejectCases, pairedWithAuthorize, rejectVerified },
  pairedWithAuthorize &&
    rejectVerified &&
    rejectCases.rPending &&
    !rejectCases.rLive &&
    !rejectCases.aLive &&
    !rejectCases.aHeld &&
    !rejectCases.seePending,
);
const deleteCases = {
  dLive: opened(D, LIVE).can(CBS_RECORD_ACTION.DELETE),
  seeLive: opened(S, LIVE).can(CBS_RECORD_ACTION.DELETE),
  seeNoStatus: opened(S).can(CBS_RECORD_ACTION.DELETE),
  dPending: opened(D, INAU).can(CBS_RECORD_ACTION.DELETE),
  seePending: opened(S, INAU).can(CBS_RECORD_ACTION.DELETE),
  makerOnPending: maker.can(CBS_RECORD_ACTION.DELETE),
  editLive: opened(I, LIVE, CBS_EDIT_MODE).can(CBS_RECORD_ACTION.DELETE),
};
recordTest(
  "3.6 Delete works on a LIVE record in VIEW, opened with 'S' or 'D' (a missing status is LIVE); never on a pending one, not even for its maker, nor while editing",
  "opened with S / D (LIVE, none, INAU) · its maker, A · I, EDIT",
  deleteCases,
  deleteCases.dLive &&
    deleteCases.seeLive &&
    deleteCases.seeNoStatus &&
    !deleteCases.dPending &&
    !deleteCases.seePending &&
    !deleteCases.makerOnPending &&
    !deleteCases.editLive,
);
/** A held draft, for the user who held it or for someone else */
const heldDraft = (userId: string, openFunction: CbsOpenFunction, recordInputter = "MAKER") =>
  evaluateCbsAccess({
    userId,
    recordInputter,
    recordOrigin: CBS_RECORD_ORIGIN.LOADED,
    recordStatus: IHLD,
    openFunction,
    mode: openFunction === I ? CBS_EDIT_MODE : CBS_VIEW_MODE,
    grantedRights: allRights,
  }).getDisableReason(CBS_RECORD_ACTION.DELETE);
const discardCases = {
  owner: [I, S, D, A].map((fn) => heldDraft(" maker ", fn)),
  others: [I, S, D, A].map((fn) => heldDraft("CHECKER", fn)),
  noMaker: heldDraft("MAKER", I, ""),
};
recordTest(
  "3.6b A held draft: the user who held it may discard it with Delete, in EDIT and in VIEW; anyone else, or a draft that names no maker, is told why not",
  "IHLD of MAKER, opened with I (EDIT) / S / D / A, as MAKER · as CHECKER · no maker",
  discardCases,
  discardCases.owner.every((reason) => reason === null) &&
    discardCases.others.every((reason) => reason === DRAFT_OWNER_REASON) &&
    discardCases.noMaker === DRAFT_OWNER_REASON,
);
const stateCases = {
  holdPending: opened(I, INAU, CBS_EDIT_MODE).can(CBS_RECORD_ACTION.HOLD),
  holdNoStatus: opened(I, undefined, CBS_EDIT_MODE).can(CBS_RECORD_ACTION.HOLD),
  holdLive: opened(I, LIVE, CBS_EDIT_MODE).getDisableReason(CBS_RECORD_ACTION.HOLD),
  commitInView: opened(S, LIVE).getDisableReason(CBS_RECORD_ACTION.COMMIT),
  authorizeInEdit: opened(A, INAU, CBS_EDIT_MODE).can(CBS_RECORD_ACTION.AUTHORIZE),
  returnInBoth:
    opened(S).can(CBS_RECORD_ACTION.RETURN) &&
    opened(I, INAU, CBS_EDIT_MODE).can(CBS_RECORD_ACTION.RETURN),
};
recordTest(
  "3.7 Hold is disabled on a LIVE record (a missing status is LIVE); Commit, Validate and Hold need EDIT, Authorize needs VIEW; Return works in both",
  "EDIT and VIEW, status INAU / none / LIVE",
  stateCases,
  stateCases.holdPending &&
    !stateCases.holdNoStatus &&
    (stateCases.holdLive ?? "").includes("'LIVE'") &&
    (stateCases.commitInView ?? "").includes("editing") &&
    !stateCases.authorizeInEdit &&
    stateCases.returnInBoth,
);

/** Every button enabled in `mode` for a user with all rights */
const enabledIn = (mode: CbsScreenMode, recordOrigin: CbsRecordOrigin | null) => {
  const access = evaluateCbsAccess({
    userId: "CHECKER",
    recordOrigin,
    openFunction: mode === CBS_EDIT_MODE ? I : D,
    mode,
    grantedRights: allRights,
  });
  // Return has a row for VIEW and one for EDIT
  const actions = [...new Set(RECORD_ACTIONS.map(({ action }) => action))];
  return {
    enabled: actions.filter((action) => access.can(action)),
    deleteReason: access.getDisableReason(CBS_RECORD_ACTION.DELETE),
    commitReason: access.getDisableReason(CBS_RECORD_ACTION.COMMIT),
  };
};
const newEntry = enabledIn(CBS_EDIT_MODE, CBS_RECORD_ORIGIN.NEW).enabled;
recordTest(
  "3.8 Hold, Commit and Validate work on a new record: it is NEW, not LIVE, though it has no status",
  "recordOrigin NEW, no status, EDIT",
  newEntry,
  newEntry.includes(CBS_RECORD_ACTION.HOLD) &&
    newEntry.includes(CBS_RECORD_ACTION.COMMIT) &&
    newEntry.includes(CBS_RECORD_ACTION.VALIDATE),
);
const notLoaded = {
  view: enabledIn(CBS_VIEW_MODE, null),
  edit: enabledIn(CBS_EDIT_MODE, null),
  idle: enabledIn(CBS_IDLE_MODE, null).enabled,
};
const idleActions = RECORD_ACTIONS.filter(({ state }) => state === CBS_IDLE_MODE);
recordTest(
  "3.9 With no record loaded (its read failed), only Return works in VIEW and EDIT and the others say why; the IDLE buttons are not affected",
  "recordOrigin null: VIEW opened with D · EDIT opened with I · IDLE",
  notLoaded,
  [notLoaded.view, notLoaded.edit].every(
    ({ enabled, deleteReason, commitReason }) =>
      enabled.length === 1 &&
      enabled[0] === CBS_RECORD_ACTION.RETURN &&
      (deleteReason ?? "").includes("No record is loaded") &&
      (commitReason ?? "").includes("No record is loaded"),
  ) &&
    idleActions.length > 0 &&
    idleActions.every(({ action }) => notLoaded.idle.includes(action)),
);

// --- 4. The record status the panel shows (resolveRecordStatus) ---
console.log("\n── 4. Record Status (resolveRecordStatus) ──");
const statusCases = {
  sent: resolveRecordStatus({ recordStatus: "INAU" }, CBS_RECORD_ORIGIN.LOADED),
  sentLive: resolveRecordStatus({ recordStatus: "" }, CBS_RECORD_ORIGIN.LOADED),
  loadedNoStatus: resolveRecordStatus({ inputter: "U1" }, CBS_RECORD_ORIGIN.LOADED),
  loadedNoAudit: resolveRecordStatus(undefined, CBS_RECORD_ORIGIN.LOADED),
  newEntry: resolveRecordStatus(undefined, CBS_RECORD_ORIGIN.NEW),
  staleOnNew: resolveRecordStatus({ recordStatus: "IHLD" }, CBS_RECORD_ORIGIN.NEW),
};
recordTest(
  "4.1 resolveRecordStatus: a record never saved is NEW; otherwise the status the core sent, a missing one LIVE as the core reads it",
  ["INAU loaded", "'' loaded", "no status loaded", "no audit loaded", "no audit new", "IHLD new"],
  statusCases,
  statusCases.sent === CbsRecordStatus.INAU &&
    statusCases.sentLive === CbsRecordStatus.LIVE &&
    statusCases.loadedNoStatus === CbsRecordStatus.LIVE &&
    statusCases.loadedNoAudit === CbsRecordStatus.LIVE &&
    statusCases.newEntry === CbsRecordStatus.NEW &&
    statusCases.staleOnNew === CbsRecordStatus.NEW,
);

// --- 5. Only EDIT unlocks fields ---
console.log("\n── 5. isRecordEditable and isReadOnly ──");
const editableModes = CBS_SCREEN_MODES.filter(isRecordEditable);
const readOnlyModes = CBS_SCREEN_MODES.filter(
  (mode) => evaluateCbsAccess({ grantedRights: allRights, mode }).isReadOnly,
);
recordTest(
  "5.1 Only EDIT unlocks fields (isRecordEditable) and the form (isReadOnly), whatever the rights",
  "every CbsScreenMode",
  { editableModes, readOnlyModes },
  editableModes.length === 1 &&
    editableModes[0] === CBS_EDIT_MODE &&
    readOnlyModes.length === 2 &&
    !readOnlyModes.includes(CBS_EDIT_MODE),
);

// --- 6. hasAccessibilityRight Predicate Helper ---
console.log("\n── 6. hasAccessibilityRight Predicate Helper ──");
const hasSee = hasAccessibilityRight(allRights, CbsRecordFunction.SEE);
const lacksList = hasAccessibilityRight(["R", "D", "A", "S", "H"], CbsRecordFunction.LIST);
recordTest(
  "6.1 hasAccessibilityRight: Accurately checks presence or absence of specific function codes",
  'hasAccessibilityRight(allRights, "S") vs lacksList',
  { hasSee, lacksList },
  hasSee === true && lacksList === false,
);

// --- 11. verifyUserRecordAccess: the proxy's server-side rights gate ---
console.log("\n── 11. verifyUserRecordAccess Server Rights Gate ──");
const inputter = { userId: "MAKER", accessibility: ["S", "I", "N", "U", "L"] };
const gate = (requestType: string, recordFunction?: string) => {
  const denied = verifyUserRecordAccess(inputter, requestType, recordFunction);
  return denied ? (denied.funcCode ?? "refused") : "allowed";
};
const gateCases = {
  "GET S": gate("GET", "S"),
  "GET I": gate("GET", "I"),
  "GET D": gate("GET", "D"),
  "GET L": gate("GET", "L"),
  "PUT U": gate("PUT", "U"),
  "PUT n": gate(" put ", " n "),
  "PUT A": gate("PUT", "A"),
  "PUT H": gate("PUT", "H"),
  "DEL D": gate("DEL", "D"),
  "REV R": gate("REV", "R"),
  "GET Q": gate("GET", "Q"),
  "PUT I": gate("PUT", "I"),
  "PUT (no function)": gate("PUT"),
  "PUT S": gate("PUT", "S"),
  "GET A": gate("GET", "A"),
  "GET H": gate("GET", "H"),
  "AUT A": gate("AUT", "A"),
  "INQ S": gate("INQ", "S"),
};
recordTest(
  "11.1 Each allowed pair needs its own record function as a right (no mapping); a pair the core doesn't serve is refused before any right is checked",
  { user: inputter, requests: Object.keys(gateCases) },
  gateCases,
  JSON.stringify(gateCases) ===
    JSON.stringify({
      "GET S": "allowed",
      "GET I": "allowed",
      "GET D": "D",
      "GET L": "allowed",
      "PUT U": "allowed",
      "PUT n": "allowed",
      "PUT A": "A",
      "PUT H": "H",
      "DEL D": "D",
      "REV R": "R",
      "GET Q": "Q",
      "PUT I": "refused",
      "PUT (no function)": "refused",
      "PUT S": "refused",
      "GET A": "A",
      "GET H": "refused",
      "AUT A": "refused",
      "INQ S": "refused",
    }),
);

const viewer = { userId: "VIEWER", accessibility: ["S", "L"] };
const viewerPut = verifyUserRecordAccess(viewer, "PUT");
const viewerUpdate = verifyUserRecordAccess(viewer, "PUT", "U");
recordTest(
  "11.2 A see-only user can't mutate: leaving recordFunction out is refused, and PUT U needs 'U'",
  { user: viewer, requests: ["PUT without recordFunction", "PUT U"] },
  { viewerPut, viewerUpdate },
  viewerPut !== null &&
    viewerPut.funcCode === undefined &&
    viewerUpdate?.funcCode === CbsRecordFunction.UPDATE,
);

// --- 12. Four-Eyes on the server: /api/proxy reads the stored record before every authorize and reject ---
console.log("\n── 12. Server-side Four-Eyes (verifyFourEyes) ──");

recordTest(
  "12.1 isAuthorizeRequest is PUT + A only; isReverseRequest is REV + R only (case and spaces ignored)",
  "PUT A · put a · GET A · AUT A · PUT U · REV R · PUT R · REV A",
  {
    "PUT A": isAuthorizeRequest("PUT", "A"),
    "put a": isAuthorizeRequest(" put ", " a "),
    "GET A": isAuthorizeRequest("GET", "A"),
    "AUT A": isAuthorizeRequest("AUT", "A"),
    "PUT U": isAuthorizeRequest("PUT", "U"),
    "REV R": isReverseRequest("REV", "R"),
    "PUT R": isReverseRequest("PUT", "R"),
    "REV A": isReverseRequest("REV", "A"),
  },
  isAuthorizeRequest("PUT", "A") &&
    isAuthorizeRequest(" put ", " a ") &&
    !isAuthorizeRequest("GET", "A") &&
    !isAuthorizeRequest("AUT", "A") &&
    !isAuthorizeRequest("PUT", "U") &&
    isReverseRequest("REV", "R") &&
    !isReverseRequest("PUT", "R") &&
    !isReverseRequest("REV", "A"),
);

async function verifyServerFourEyes() {
  const { verifyFourEyes } = await import("../../src/app/api/_lib/record-guards");
  const authorize = (userId: string, overrides: Partial<CoreContext> = {}): CoreRequest => ({
    context: {
      idempotencyKey: "0d7f0c3e-5a3b-4f6e-9a51-6b1f4b1d2c3e",
      servicePath: "default",
      requestType: "PUT",
      controlName: "ACCOUNT",
      branchCode: "001",
      recordFunction: "A",
      authLevel: 1,
      userId,
      channel: "verify",
      ip: "127.0.0.1",
      dateTime: "2026-12-17T10:00:00+06:00",
      ...overrides,
    },
    data: { recordId: "AC1004" },
  });
  const reads: string[] = [];
  /** What each read sends besides its function: never a key, only the record's ID. */
  const readBodies: string[] = [];
  const stored =
    (data: unknown, status: CoreStatus = CoreStatus.TWOZ0): StoredRecordLoader =>
    async ({ context, data: readData }) => {
      reads.push(`${context.requestType} ${context.recordFunction} ${context.controlName}`);
      readBodies.push(JSON.stringify({ key: context.idempotencyKey, data: readData }));
      return buildCoreReply(status, { data: data ?? undefined, message: status.meaning });
    };
  const NOT_FOUND = CoreStatus.FOURZ13;
  const DENIED = CoreStatus.FOURZ22.name;
  /** A stored record as the core sends it: its columns, the audit block among them, in `record`. */
  const asStored = (record: Record<string, unknown>) => ({ recordId: "AC1004", record });
  const madeByTeller = stored(asStored({ auditData: [{ inputter: " teller01 " }] }));

  const results = {
    maker: (await verifyFourEyes(authorize("TELLER01"), madeByTeller))?.status.name ?? "allowed",
    checker: (await verifyFourEyes(authorize("TELLER02"), madeByTeller))?.status.name ?? "allowed",
    noMaker: (await verifyFourEyes(authorize("TELLER02"), stored(asStored({ id: "AC1004" }))))
      ?.status.name,
    // An audit block beside the record, or one that isn't the core's list of one stamp, names no maker
    besideRecord: (
      await verifyFourEyes(
        authorize("TELLER01"),
        stored({ ...asStored({}), auditData: [{ inputter: "teller01" }] }),
      )
    )?.status.name,
    bareObject: (
      await verifyFourEyes(
        authorize("TELLER01"),
        stored(asStored({ auditData: { inputter: "teller01" } })),
      )
    )?.status.name,
    oldNames: (
      await verifyFourEyes(
        authorize("TELLER01"),
        stored(asStored({ auditData: [{ recInputter: "teller01" }] })),
      )
    )?.status.name,
    // A done read whose data isn't a record is a failure (FIVEZ0), never a done code passed on
    notARecord: (
      await verifyFourEyes(authorize("TELLER02"), stored({ auditData: { inputter: "x" } }))
    )?.status.name,
    notFound: (await verifyFourEyes(authorize("TELLER02"), stored(null, NOT_FOUND)))?.status.name,
    // A token the core refused on the read keeps its code, so the proxy still ends the session
    tokenRefused: (await verifyFourEyes(authorize("TELLER02"), stored(null, CoreStatus.FOURZ4)))
      ?.status.name,
    save:
      (await verifyFourEyes(authorize("TELLER01", { recordFunction: "U" }), madeByTeller))?.status
        .name ?? "allowed",
    modelMaker: (
      await verifyFourEyes(
        authorize("TELLER01", { controlName: CbsControlTable.MODEL_DEFINITION }),
        madeByTeller,
      )
    )?.status.name,
    // The status the core sends changes nothing: only the maker is refused
    checkerAnyStatus: await Promise.all(
      ["INAU", "IHLD", ""].map(
        async (recordStatus) =>
          (
            await verifyFourEyes(
              authorize("TELLER02"),
              stored(asStored({ auditData: [{ inputter: "teller01", recordStatus }] })),
            )
          )?.status.name ?? "allowed",
      ),
    ),
  };
  recordTest(
    "12.2 The maker's own authorize (PUT A, on a record or a model) gets FOURZ22 (HTTP 403); another user passes whatever the status (INAU, IHLD, LIVE); the maker is the inputter of the one stamp in the record's auditData list; a record that names no maker (an audit block beside the record, a bare object instead of the list, or the old rec* names) is FOURZ22, one that is missing FOURZ13, a done read that isn't a record FIVEZ0, a read refused for its token keeps FOURZ4; a save isn't checked; each check is one GET + A read of the same table, sending only the record's ID and no idempotency key",
    { inputter: "teller01", users: ["TELLER01", "TELLER02"] },
    { ...results, reads, readBodies: [...new Set(readBodies)] },
    results.maker === DENIED &&
      results.checker === "allowed" &&
      results.noMaker === DENIED &&
      results.besideRecord === DENIED &&
      results.bareObject === DENIED &&
      results.oldNames === DENIED &&
      results.notARecord === CoreStatus.FIVEZ0.name &&
      results.notFound === NOT_FOUND.name &&
      results.tokenRefused === CoreStatus.FOURZ4.name &&
      results.save === "allowed" &&
      results.modelMaker === DENIED &&
      results.checkerAnyStatus.every((status) => status === "allowed") &&
      readBodies.every((body) => body === JSON.stringify({ data: { recordId: "AC1004" } })) &&
      JSON.stringify(reads) ===
        JSON.stringify([
          "GET A ACCOUNT",
          "GET A ACCOUNT",
          "GET A ACCOUNT",
          "GET A ACCOUNT",
          "GET A ACCOUNT",
          "GET A ACCOUNT",
          "GET A ACCOUNT",
          "GET A ACCOUNT",
          "GET A ACCOUNT",
          `GET A ${CbsControlTable.MODEL_DEFINITION}`,
          "GET A ACCOUNT",
          "GET A ACCOUNT",
          "GET A ACCOUNT",
        ]),
  );

  // 12.2b A reject gets the same check, on the pending copy (GET + A): the live copy may have
  // another maker, who may then reject this change, while this change's own maker may not.
  const reject = (userId: string) => authorize(userId, { requestType: "REV", recordFunction: "R" });
  reads.length = 0;
  const revResults = {
    byMaker: (await verifyFourEyes(reject("TELLER01"), madeByTeller))?.status.name ?? "allowed",
    byChecker: (await verifyFourEyes(reject("TELLER02"), madeByTeller))?.status.name ?? "allowed",
    notFound: (await verifyFourEyes(reject("TELLER02"), stored(null, NOT_FOUND)))?.status.name,
  };
  recordTest(
    "12.2b The maker's own reject gets FOURZ22 (HTTP 403); another user passes; a record that can't be read is refused; one read of the pending copy (GET + A) each",
    { inputter: "teller01", users: ["TELLER01", "TELLER02"] },
    { ...revResults, reads },
    revResults.byMaker === DENIED &&
      revResults.byChecker === "allowed" &&
      revResults.notFound === NOT_FOUND.name &&
      JSON.stringify(reads) === JSON.stringify(["GET A ACCOUNT", "GET A ACCOUNT", "GET A ACCOUNT"]),
  );

  // 12.3 Regression: config saves forwarded the browser's audit block, so a maker could name
  // someone else as inputter and then pass Four-Eyes on their own record. The core stamps the
  // audit itself, so none of the browser's audit block reaches it.
  const { withoutClientAudit } = await import("../../src/app/api/_lib/record-guards");
  const forged = {
    recordStatus: "",
    inputter: "SOMEONE.ELSE",
    inputDateTime: "2026-01-01T00:00:00Z",
    authorizer: "CHECKER",
    authDateTime: "2026-01-01T00:00:00Z",
    branchCode: "999",
    currNumber: 4,
  };
  const stripped = {
    object: withoutClientAudit({ title: "x", auditData: forged }),
    list: withoutClientAudit({ title: "x", auditData: [forged] }),
    noAudit: withoutClientAudit({ title: "x" }),
  };
  recordTest(
    "12.3 A save or hold forwards the record without its audit column (maker, authorizer, times, status, branch and version never reach the core, which stamps them itself), whatever shape the browser sent",
    { auditData: forged },
    stripped,
    JSON.stringify(stripped) ===
      JSON.stringify({ object: { title: "x" }, list: { title: "x" }, noAudit: { title: "x" } }),
  );
}

verifyServerFourEyes()
  .catch((err: unknown) => {
    recordTest("12.x Server-side Four-Eyes suite crashed", {}, String(err), false);
  })
  .finally(() => {
    const passedTests = testCases.filter((t) => t.passed).length;
    const failedTests = testCases.filter((t) => !t.passed).length;

    console.log(
      "\n================================================================================",
    );
    if (failedTests === 0) {
      console.log(
        `>>> SUCCESS: ALL ${passedTests} CBS-ACCESS SECURITY CAPABILITIES VALIDATED 100% CLEAN! <<<`,
      );
    } else {
      console.error(`>>> FAILURE: ${failedTests} TESTS FAILED! <<<`);
      process.exit(1);
    }
    console.log(
      "================================================================================\n",
    );
  });
