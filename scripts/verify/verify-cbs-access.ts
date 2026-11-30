/**
 * CBS ACCESS CONTROL & RIDASHL DOMAIN VERIFICATION
 *
 * Validates domain security, Four-Eyes Maker-Checker compliance,
 * and record lifecycle action gating:
 *
 * 1. Full Access Profile Capability Grants
 * 2. IDLE Mode Operational Action Guards
 * 3. Active Pending Record (UA) Lifecycle Actions
 * 4. Live Authorized Record (AU) Lifecycle Actions
 * 5. Read-Only / Lookup Profile Enforcement
 * 6. Screen Mode Read-Only Lock Matrix
 * 7. Four-Eyes Maker-Checker Anti-Fraud Guard (userId === recordInputter)
 * 8. Diagnostic Tooltip Explanations (getDisableReason)
 * 9. hasAccessibilityRight Predicate Helper
 * 10-11. Designer field lock and the proxy's rights gate
 * 12. Server-side Four-Eyes (verifyFourEyes) and the audit fields a save may carry (withoutClientAudit)
 *
 * Usage:
 *   pnpm tsx scripts/verify/verify-cbs-access.ts
 */

import {
  evaluateCbsAccess,
  FOUR_EYES_REASON,
  hasAccessibilityRight,
  isAuthorizeRequest,
  isRecordEditable,
  resolveRecordStatus,
  verifyUserRecordAccess,
} from "@/lib/cbs-access";
import type { ApiResponse, GrpcEnvelope } from "@/lib/data-schemas";
import { CBS_IDLE_MODE, CbsRecordFunction } from "@/types";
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

// --- 1. Full Access Profile Capability Grants ---
console.log("\n── 1. Full Access Capability Grants ──");
const fullRights: readonly CbsRecordFunction[] = ["R", "I", "D", "A", "S", "H", "L"];
const fullAccess = evaluateCbsAccess({ grantedRights: fullRights });
recordTest(
  "1.1 Full Access (RIDASHL): Grants all core capability permissions",
  'grantedRights: ["R", "I", "D", "A", "S", "H", "L"]',
  {
    canSee: fullAccess.canSee,
    canInput: fullAccess.canInput,
    canList: fullAccess.canList,
    grantedRights: fullAccess.grantedRights,
  },
  fullAccess.canSee &&
    fullAccess.canInput &&
    fullAccess.canList &&
    fullAccess.hasFunctionRight(CbsRecordFunction.AUTHORIZE) &&
    !fullAccess.isReadOnly &&
    fullAccess.grantedRights.length === 7,
);

// --- 2. IDLE Mode Operational Action Guards ---
console.log("\n── 2. IDLE Mode Operational Action Guards ──");
const idleAccess = evaluateCbsAccess({
  grantedRights: fullRights,
  mode: "IDLE",
});
recordTest(
  "2.1 IDLE Mode Guard: Action buttons are locked until an active record is loaded",
  '{ mode: "IDLE" }',
  {
    canDelete: idleAccess.canDelete,
    canHold: idleAccess.canHold,
    canAuthorize: idleAccess.canAuthorize,
    canReverse: idleAccess.canReverse,
  },
  !idleAccess.canDelete &&
    !idleAccess.canHold &&
    !idleAccess.canAuthorize &&
    !idleAccess.canReverse,
);

// --- 3. Active Pending Record (UA) Lifecycle Actions ---
console.log("\n── 3. Active Pending Record (UA) Lifecycle ──");
const pendingAccess = evaluateCbsAccess({
  userId: "TELLER02",
  recordInputter: "TELLER01",
  recordStatus: "UA",
  mode: "I",
  grantedRights: fullRights,
});
recordTest(
  "3.1 Pending Record (UA) in Input mode: Permits Authorize and Hold; Blocks Delete (D mode only) and Reverse",
  '{ recordStatus: "UA", recordInputter: "TELLER01", userId: "TELLER02", mode: "I" }',
  {
    canAuthorize: pendingAccess.canAuthorize,
    canHold: pendingAccess.canHold,
    canDelete: pendingAccess.canDelete,
    canReverse: pendingAccess.canReverse,
  },
  pendingAccess.canAuthorize &&
    pendingAccess.canHold &&
    !pendingAccess.canDelete &&
    !pendingAccess.canReverse,
);

// 3.1b In Authorize mode the checker may reject the pending request (Reverse beside Authorize)
const rejectAccess = evaluateCbsAccess({
  userId: "TELLER02",
  recordInputter: "TELLER01",
  recordStatus: "UA",
  mode: CbsRecordFunction.AUTHORIZE,
  grantedRights: fullRights,
});
recordTest(
  "3.1b Pending Record (UA) in Authorize mode: Authorize and Reject (Reverse) both permitted",
  '{ recordStatus: "UA", mode: "A" }',
  {
    canAuthorize: rejectAccess.canAuthorize,
    canReverse: rejectAccess.canReverse,
    reverseReason: rejectAccess.getDisableReason(CbsRecordFunction.REVERSE),
  },
  rejectAccess.canAuthorize &&
    rejectAccess.canReverse &&
    rejectAccess.getDisableReason(CbsRecordFunction.REVERSE) === null,
);

// 3.1d The maker of a pending record, opened in Authorize mode, may delete (withdraw) it; a
// checker in the same mode may not (Delete needs 'D' mode for them)
const makerWithdraw = evaluateCbsAccess({
  userId: "TELLER01",
  recordInputter: "TELLER01",
  recordStatus: "UA",
  mode: CbsRecordFunction.AUTHORIZE,
  grantedRights: fullRights,
});
recordTest(
  "3.1d Maker withdraw: Delete enabled for the maker's own UA record in Authorize mode, not for a checker",
  '{ mode: "A", recordStatus: "UA", maker vs checker }',
  {
    makerDelete: makerWithdraw.canDelete,
    makerReason: makerWithdraw.getDisableReason(CbsRecordFunction.DELETE),
    checkerDelete: rejectAccess.canDelete,
  },
  makerWithdraw.canDelete &&
    makerWithdraw.getDisableReason(CbsRecordFunction.DELETE) === null &&
    !rejectAccess.canDelete,
);

// 3.1c Four-Eyes also guards Reverse: the maker can neither reject nor reverse their own record
const makerReject = evaluateCbsAccess({
  userId: "TELLER01",
  recordInputter: "TELLER01",
  recordStatus: "UA",
  mode: CbsRecordFunction.AUTHORIZE,
  grantedRights: fullRights,
});
const makerReverse = evaluateCbsAccess({
  userId: "TELLER01",
  recordInputter: "TELLER01",
  recordStatus: "AU",
  mode: CbsRecordFunction.REVERSE,
  grantedRights: fullRights,
});
recordTest(
  "3.1c Four-Eyes on Reverse: the maker can't reject (UA/A) or reverse (AU/R) their own record, with the Four-Eyes reason",
  '{ userId: "TELLER01", recordInputter: "TELLER01" }',
  {
    rejectAllowed: makerReject.canReverse,
    reverseAllowed: makerReverse.canReverse,
    reason: makerReverse.getDisableReason(CbsRecordFunction.REVERSE),
  },
  !makerReject.canReverse &&
    !makerReverse.canReverse &&
    makerReverse.getDisableReason(CbsRecordFunction.REVERSE) === FOUR_EYES_REASON,
);

// 3.2 Hold needs the 'H' right, as the proxy's HLD check does: Input alone is not enough
const inputOnlyAccess = evaluateCbsAccess({
  userId: "TELLER02",
  recordInputter: "TELLER01",
  recordStatus: "UA",
  mode: "I",
  grantedRights: ["I", "S"],
});
recordTest(
  "3.2 Hold Right: An 'I'-only user can't Hold, and the reason names the missing 'H'",
  'grantedRights: ["I", "S"], recordStatus: "UA"',
  {
    canHold: inputOnlyAccess.canHold,
    reason: inputOnlyAccess.getDisableReason(CbsRecordFunction.HOLD),
  },
  !inputOnlyAccess.canHold &&
    (inputOnlyAccess.getDisableReason(CbsRecordFunction.HOLD) ?? "").includes("'H'"),
);

// --- 4. Live Authorized Record (AU) Lifecycle Actions ---
console.log("\n── 4. Live Authorized Record (AU) Lifecycle ──");
const liveAccess = evaluateCbsAccess({
  userId: "TELLER02",
  recordStatus: "AU",
  mode: "S",
  grantedRights: fullRights,
});
recordTest(
  "4.1 Live Record (AU) in See mode: Permits Reversal; Blocks Authorize, Hold, and Delete (D mode only)",
  '{ recordStatus: "AU", mode: "S" }',
  {
    canReverse: liveAccess.canReverse,
    canAuthorize: liveAccess.canAuthorize,
    canDelete: liveAccess.canDelete,
    canHold: liveAccess.canHold,
  },
  liveAccess.canReverse && !liveAccess.canAuthorize && !liveAccess.canDelete && !liveAccess.canHold,
);

// --- 4.2 Reversed / Terminated Record (RNA) Lifecycle ---
const reversedAccess = evaluateCbsAccess({
  recordStatus: "RNA",
  mode: "S",
  grantedRights: fullRights,
});
recordTest(
  "4.2 Reversed Record (RNA): All operational actions locked on reversed/deleted records",
  '{ recordStatus: "RNA", mode: "S" }',
  {
    canAuthorize: reversedAccess.canAuthorize,
    canReverse: reversedAccess.canReverse,
    canDelete: reversedAccess.canDelete,
    isReadOnly: reversedAccess.isReadOnly,
  },
  !reversedAccess.canAuthorize &&
    !reversedAccess.canReverse &&
    !reversedAccess.canDelete &&
    reversedAccess.isReadOnly,
);

// --- 4.3 New entry (NEW): never saved, so nothing to delete; it can still be held ---
const newEntryAccess = evaluateCbsAccess({
  recordStatus: "NEW",
  mode: CbsRecordFunction.INPUT,
  grantedRights: fullRights,
});
recordTest(
  "4.3 New Entry (NEW) in Input mode: Delete blocked with a reason; Hold and Input allowed",
  '{ recordStatus: "NEW", mode: "I" }',
  {
    canDelete: newEntryAccess.canDelete,
    deleteReason: newEntryAccess.getDisableReason(CbsRecordFunction.DELETE),
    canHold: newEntryAccess.canHold,
    canInput: newEntryAccess.canInput,
  },
  !newEntryAccess.canDelete &&
    (newEntryAccess.getDisableReason(CbsRecordFunction.DELETE) ?? "").includes(
      "Delete ('D') mode",
    ) &&
    newEntryAccess.canHold &&
    newEntryAccess.canInput,
);

// --- 4.4 Effective status (resolveRecordStatus): the core mostly sends recStatus "" ---
const statusCases = {
  sent: resolveRecordStatus({ recStatus: " ua ", recAuthorizer: "X" }, "S"),
  newEntry: resolveRecordStatus(undefined, CbsRecordFunction.INPUT),
  emptyNewEntry: resolveRecordStatus({}, CbsRecordFunction.INPUT),
  noAuditSee: resolveRecordStatus(undefined, CbsRecordFunction.SEE),
  pendingRead: resolveRecordStatus({ recStatus: "", recAuthorizer: "OLD" }, "A"),
  authorized: resolveRecordStatus({ recStatus: "", recAuthorizer: "IA0263640" }, "S"),
  unknown: resolveRecordStatus({ recStatus: "", recAuthorizer: "" }, CbsRecordFunction.INPUT),
};
recordTest(
  "4.4 resolveRecordStatus: sent status wins; no audit in Input is NEW; empty in Authorize is UA; empty with an authorizer is AU; otherwise unknown",
  [
    "UA sent",
    "no audit, I",
    "{} , I",
    "no audit, S",
    '"" + authorizer, A',
    '"" + authorizer, S',
    '"" no authorizer, I',
  ],
  statusCases,
  statusCases.sent === "UA" &&
    statusCases.newEntry === "NEW" &&
    statusCases.emptyNewEntry === "NEW" &&
    statusCases.noAuditSee === "" &&
    statusCases.pendingRead === "UA" &&
    statusCases.authorized === "AU" &&
    statusCases.unknown === "",
);

// --- 5. Read-Only / Lookup Profile (R, S, L) ---
console.log("\n── 5. Read-Only / Lookup Profile Enforcement ──");
const lookupRights: readonly CbsRecordFunction[] = ["R", "S", "L"];
const lookupAccess = evaluateCbsAccess({ grantedRights: lookupRights });
recordTest(
  "5.1 Read-Only Profile (R, S, L): Forces isReadOnly when 'I' (Input) right is missing",
  'grantedRights: ["R", "S", "L"]',
  {
    canSee: lookupAccess.canSee,
    canList: lookupAccess.canList,
    canInput: lookupAccess.canInput,
    isReadOnly: lookupAccess.isReadOnly,
  },
  lookupAccess.canSee && lookupAccess.canList && !lookupAccess.canInput && lookupAccess.isReadOnly,
);

// --- 6. Screen Mode Read-Only Lock Matrix ---
console.log("\n── 6. Screen Mode Read-Only Lock Matrix ──");
const seeLock = evaluateCbsAccess({ grantedRights: fullRights, mode: CbsRecordFunction.SEE });
const holdLock = evaluateCbsAccess({ grantedRights: fullRights, mode: CbsRecordFunction.HOLD });
const inputEdit = evaluateCbsAccess({ grantedRights: fullRights, mode: CbsRecordFunction.INPUT });
recordTest(
  "6.1 Screen Mode Matrix: Non-input modes (S, H, A, D, R) lock form; 'I' mode unlocks",
  '{ modes: ["S", "H", "I"] }',
  {
    seeIsReadOnly: seeLock.isReadOnly,
    holdIsReadOnly: holdLock.isReadOnly,
    inputIsReadOnly: inputEdit.isReadOnly,
  },
  seeLock.isReadOnly && holdLock.isReadOnly && !inputEdit.isReadOnly,
);

// --- 7. Four-Eyes Maker-Checker Anti-Fraud Guard ---
console.log("\n── 7. Four-Eyes Maker-Checker Compliance ──");
const fourEyesViolation = evaluateCbsAccess({
  userId: " teller01 ",
  recordInputter: "TELLER01", // Case & whitespace insensitive match
  recordStatus: "UA",
  mode: "A",
  grantedRights: fullRights,
});
recordTest(
  "7.1 Four-Eyes Guard: Blocks authorization when Maker (Inputter) attempts to authorize own record",
  '{ userId: " teller01 ", recordInputter: "TELLER01", recordStatus: "UA", mode: "A" }',
  {
    isFourEyesViolation: fourEyesViolation.isFourEyesViolation,
    canAuthorize: fourEyesViolation.canAuthorize,
    disableReason: fourEyesViolation.getDisableReason(CbsRecordFunction.AUTHORIZE),
  },
  fourEyesViolation.isFourEyesViolation &&
    !fourEyesViolation.canAuthorize &&
    Boolean(
      fourEyesViolation
        .getDisableReason(CbsRecordFunction.AUTHORIZE)
        ?.includes("Maker/Inputter cannot authorize"),
    ),
);

// --- 8. getDisableReason Diagnostic Tooltip Explanations ---
console.log("\n── 8. Diagnostic Tooltip Explanations (getDisableReason) ──");
const lackingUser = evaluateCbsAccess({ grantedRights: [CbsRecordFunction.SEE] });
const deleteOnUnknown = evaluateCbsAccess({
  userId: "TELLER02",
  recordStatus: "",
  mode: "D",
  grantedRights: fullRights,
});
const validAuth = pendingAccess.getDisableReason(CbsRecordFunction.AUTHORIZE);
recordTest(
  "8.1 Tooltip Diagnostics: Explains missing rights, blocks delete with no loaded record, and returns null when permitted",
  "getDisableReason for missing rights, delete on an unknown status, and valid pending auth",
  {
    missingRightReason: lackingUser.getDisableReason(CbsRecordFunction.AUTHORIZE),
    deleteOnUnknownReason: deleteOnUnknown.getDisableReason(CbsRecordFunction.DELETE),
    validAuthReason: validAuth,
  },
  Boolean(
    lackingUser
      .getDisableReason(CbsRecordFunction.AUTHORIZE)
      ?.includes("Access Denied: Missing 'A' capability"),
  ) &&
    Boolean(
      deleteOnUnknown.getDisableReason(CbsRecordFunction.DELETE)?.includes("must be 'UA' or 'AU'"),
    ) &&
    validAuth === null,
);

// --- 9. hasAccessibilityRight Predicate Helper ---
console.log("\n── 9. hasAccessibilityRight Predicate Helper ──");
const hasSee = hasAccessibilityRight(fullRights, CbsRecordFunction.SEE);
const lacksList = hasAccessibilityRight(["R", "I", "D", "A", "S", "H"], CbsRecordFunction.LIST);
recordTest(
  "9.1 hasAccessibilityRight: Accurately checks presence or absence of specific function codes",
  'hasAccessibilityRight(fullRights, "S") vs lacksList',
  { hasSee, lacksList },
  hasSee === true && lacksList === false,
);

// --- 10. isRecordEditable: designer field lock (fields are editable only in Input) ---
console.log("\n── 10. isRecordEditable Designer Field Lock ──");
const editableModes = [CBS_IDLE_MODE, ...Object.values(CbsRecordFunction)].filter(isRecordEditable);
recordTest(
  "10.1 isRecordEditable: Only Input ('I') mode unlocks designer fields",
  "every CbsScreenMode",
  { editableModes },
  editableModes.length === 1 && editableModes[0] === CbsRecordFunction.INPUT,
);

const viewOnlyModes = [CBS_IDLE_MODE, ...Object.values(CbsRecordFunction)].filter(
  (mode) => evaluateCbsAccess({ grantedRights: fullRights, mode }).isViewOnly,
);
recordTest(
  "10.2 isViewOnly: Only See ('S') and Authorize ('A') lock the action bar's Commit/Validate/Hold",
  "every CbsScreenMode",
  { viewOnlyModes },
  viewOnlyModes.length === 2 &&
    viewOnlyModes.includes(CbsRecordFunction.SEE) &&
    viewOnlyModes.includes(CbsRecordFunction.AUTHORIZE),
);

// --- 11. verifyUserRecordAccess: the proxy's server-side rights gate ---
console.log("\n── 11. verifyUserRecordAccess Server Rights Gate ──");
const inputter = { userId: "MAKER", accessibility: ["S", "I", "L"] };
const gate = (requestType: string, recordFunction?: string) =>
  verifyUserRecordAccess(inputter, requestType, recordFunction)?.funcCode ?? "allowed";
const gateCases = {
  "PUT I": gate("PUT", "I"),
  "PUT (no function)": gate("PUT"),
  "PUT S": gate("PUT", "S"),
  "AUT A": gate("AUT", "A"),
  "AUT I": gate("AUT", "I"),
  "HLD (no function)": gate("HLD"),
  "PUT d": gate("PUT", " d "),
  "INQ S": gate("INQ", "S"),
  "GET S": gate("GET", "S"),
};
recordTest(
  "11.1 A mutation always needs a right: a missing or non-controlled function needs 'I', and a verb's own right ('A' for AUT) can't be bypassed by the function sent",
  { user: inputter, requests: Object.keys(gateCases) },
  gateCases,
  JSON.stringify(gateCases) ===
    JSON.stringify({
      "PUT I": "allowed",
      "PUT (no function)": "allowed",
      "PUT S": "allowed",
      "AUT A": "A",
      "AUT I": "A",
      "HLD (no function)": "H",
      "PUT d": "D",
      "INQ S": "allowed",
      "GET S": "allowed",
    }),
);

const viewer = { userId: "VIEWER", accessibility: ["S", "L"] };
const viewerPut = verifyUserRecordAccess(viewer, "PUT");
recordTest(
  "11.2 A see-only user can't mutate by leaving recordFunction out",
  { user: viewer, request: "PUT without recordFunction" },
  viewerPut,
  viewerPut?.funcCode === CbsRecordFunction.INPUT,
);

// --- 12. Four-Eyes on the server: /api/proxy reads the pending record before every authorize ---
console.log("\n── 12. Server-side Four-Eyes (verifyFourEyes) ──");

recordTest(
  "12.1 isAuthorizeRequest: AUT and any mutation sent with 'A' authorize; a read with 'A' and a save don't",
  "AUT A · PUT A · GET A · PUT I",
  {
    "AUT A": isAuthorizeRequest("AUT", "A"),
    "PUT A": isAuthorizeRequest("PUT", "A"),
    "GET A": isAuthorizeRequest("GET", "A"),
    "PUT I": isAuthorizeRequest("PUT", "I"),
  },
  isAuthorizeRequest("AUT", "A") &&
    isAuthorizeRequest("PUT", "A") &&
    !isAuthorizeRequest("GET", "A") &&
    !isAuthorizeRequest("PUT", "I"),
);

async function verifyServerFourEyes() {
  const { verifyFourEyes } = await import("../../src/app/api/_lib/record-guards");
  const authorize = (userId: string, overrides: Partial<GrpcEnvelope> = {}): GrpcEnvelope => ({
    servicePath: "default",
    requestType: "AUT",
    controlName: "ACCOUNT",
    branchCode: "001",
    recordFunction: "A",
    recordId: "AC1004",
    authLevel: 1,
    userId,
    clientId: "verify",
    data: {},
    ...overrides,
  });
  const reads: string[] = [];
  const pending =
    (data: unknown, statusCode = 200): StoredRecordLoader =>
    async (envelope) => {
      reads.push(`${envelope.requestType} ${envelope.recordFunction}`);
      return (
        statusCode === 200
          ? { status: "SUCCESS", statusCode, message: "", data }
          : { status: "RECORD_NOT_FOUND", statusCode, message: "not found", data: null }
      ) as ApiResponse;
    };
  const madeByTeller = pending({ auditData: { recInputter: " teller01 " } });

  const results = {
    maker: (await verifyFourEyes(authorize("TELLER01"), madeByTeller))?.status ?? "allowed",
    checker: (await verifyFourEyes(authorize("TELLER02"), madeByTeller))?.status ?? "allowed",
    noMaker: (await verifyFourEyes(authorize("TELLER02"), pending({ id: "AC1004" })))?.status,
    notFound: (await verifyFourEyes(authorize("TELLER02"), pending(null, 404)))?.status,
    save:
      (
        await verifyFourEyes(
          authorize("TELLER01", { requestType: "PUT", recordFunction: "I" }),
          madeByTeller,
        )
      )?.status ?? "allowed",
    // A model authorize (AMC) reads its pending model with GMC, the only verb the core serves it on
    modelMaker: (
      await verifyFourEyes(
        authorize("TELLER01", { requestType: "AMC", controlName: "MODEL.CONFIG" }),
        madeByTeller,
      )
    )?.status,
  };
  recordTest(
    "12.2 The maker's own authorize (AUT, or AMC on a model) gets 403; another user passes; a record that can't be read or names no maker is refused; a save isn't checked",
    { inputter: "teller01", users: ["TELLER01", "TELLER02"] },
    { ...results, reads },
    results.maker === 403 &&
      results.checker === "allowed" &&
      results.noMaker === 409 &&
      results.notFound === 404 &&
      results.save === "allowed" &&
      results.modelMaker === 403 &&
      JSON.stringify(reads) === JSON.stringify(["GET A", "GET A", "GET A", "GET A", "GMC A"]),
  );

  // 12.2b A reverse (reject of a pending record, or reversal of a live one) gets the same check.
  // REV doesn't say which copy it acts on: the pending copy is read first, then the live one.
  const reverse = (userId: string) =>
    authorize(userId, { requestType: "REV", recordFunction: "R" });
  const liveOnly =
    (inputter: string): StoredRecordLoader =>
    async (envelope) => {
      revReads.push(`${envelope.requestType} ${envelope.recordFunction}`);
      return (
        envelope.recordFunction === "A"
          ? { status: "RECORD_NOT_FOUND", statusCode: 404, message: "not found", data: null }
          : {
              status: "SUCCESS",
              statusCode: 200,
              message: "",
              data: { auditData: { recInputter: inputter } },
            }
      ) as ApiResponse;
    };
  const revReads: string[] = [];
  const revResults = {
    rejectByMaker: (await verifyFourEyes(reverse("TELLER01"), madeByTeller))?.status ?? "allowed",
    rejectByChecker: (await verifyFourEyes(reverse("TELLER02"), madeByTeller))?.status ?? "allowed",
    reversalByMaker: (await verifyFourEyes(reverse("TELLER01"), liveOnly("TELLER01")))?.status,
    reversalByChecker:
      (await verifyFourEyes(reverse("TELLER02"), liveOnly("TELLER01")))?.status ?? "allowed",
  };
  recordTest(
    "12.2b The maker's own reverse (reject or reversal) gets 403; another user passes; a live record is read when no pending copy exists",
    { inputter: "teller01", users: ["TELLER01", "TELLER02"] },
    { ...revResults, revReads },
    revResults.rejectByMaker === 403 &&
      revResults.rejectByChecker === "allowed" &&
      revResults.reversalByMaker === 403 &&
      revResults.reversalByChecker === "allowed" &&
      JSON.stringify(revReads) === JSON.stringify(["GET A", "GET S", "GET A", "GET S"]),
  );

  // 12.3 Regression: config saves forwarded the browser's audit block, so a maker could name
  // someone else as inputter and then pass Four-Eyes on their own record. Only the edited
  // version (recCurrNumber) may reach the core.
  const { withoutClientAudit } = await import("../../src/app/api/_lib/record-guards");
  const forged = {
    recStatus: "AU",
    recInputter: "SOMEONE.ELSE",
    recInputTime: "2026-01-01T00:00:00Z",
    recAuthorizer: "CHECKER",
    recAuthTime: "2026-01-01T00:00:00Z",
    recBranchCode: "999",
    recCurrNumber: 4,
  };
  const stripped = {
    withVersion: withoutClientAudit({ title: "x", auditData: forged }),
    coreName: withoutClientAudit({ title: "x", auditFields: { recInputter: "SOMEONE.ELSE" } }),
    noAudit: withoutClientAudit({ title: "x" }),
  };
  recordTest(
    "12.3 A save's audit block keeps only recCurrNumber (maker, authorizer, times, status and branch never reach the core) and is always sent, empty for a new record (the core NPEs without it)",
    { auditData: forged, auditFields: { recInputter: "SOMEONE.ELSE" } },
    stripped,
    JSON.stringify(stripped) ===
      JSON.stringify({
        withVersion: { title: "x", auditData: { recCurrNumber: 4 } },
        coreName: { title: "x", auditData: {} },
        noAudit: { title: "x", auditData: {} },
      }),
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
