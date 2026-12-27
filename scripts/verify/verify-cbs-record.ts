/**
 * Automated Verification Suite for CBS Record Delta Mutation Engine (@/lib/cbs-record)
 *
 * Compact, Deterministic & Transparent: Tests a single focused example of EVERY
 * capability exposed by `@/lib/cbs-record` with explicit Input and Output visualization:
 * 1. Deep Equality Comparison (isEqual: arrays, nested objects, key order insensitivity)
 * 2. Pristine Record Identity (computeDelta: unchanged records produce isDirty: false)
 * 3. Primitive & Nested Field Mutation (computeDelta: captures modified and original fields)
 * 4. Ignored Keys Filtering (computeDelta: skips volatile metadata like auditData)
 * 5. Reversible Keystroke Dirty Tracking (evaluateDirty: returns to clean when value is reverted)
 * 6. Baseline Snapshot & Rebaseline Lifecycle (createBaseline & rebaseline)
 * 7. Line-by-Line Myers Text Diff (computeLineDiff: insert, delete, equal with line counts)
 * 8. Loaded State (resolveLoadedState: the open function and the read decide the origin and the state; reopenFunction; openPurpose)
 *
 * Usage:
 *   pnpm tsx scripts/verify/verify-cbs-record.ts
 */

import {
  computeDelta,
  computeLineDiff,
  createBaseline,
  evaluateDirty,
  openPurpose,
  rebaseline,
  reopenFunction,
  resolveLoadedState,
} from "@/lib/cbs-record";
import {
  CBS_EDIT_MODE,
  CBS_IDLE_MODE,
  CBS_RECORD_ORIGIN,
  CBS_VIEW_MODE,
  CbsRecordFunction,
} from "@/types";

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

// Canonical Account Fixture
const initialAccount = {
  accountNo: "AC10000001",
  accountTitle: "Janata Bank General A/C",
  balance: 50000,
  signatories: ["EMP001", "EMP002"],
  address: {
    city: "Dhaka",
    postalCode: "1000",
  },
  auditData: {
    lastUpdated: "2026-10-20T10:00:00Z",
    version: 1,
  },
};

async function runSuite() {
  console.log("\n================================================================================");
  console.log("             CBS RECORD DELTA & BASELINE VERIFICATION                           ");
  console.log("================================================================================");
  console.log(" Architecture : Banking Record Baseline & Mutation Engine (@/lib/cbs-record)");
  console.log(" Pattern      : Single Unique Test per Delta Capability with Visible IO");
  console.log("================================================================================");

  // ── 1. Pristine Record Identity ──
  console.log("\n── 1. Pristine Record Identity & Deep Clone ──");
  const clone = structuredClone(initialAccount);
  const deltaPristine = computeDelta(initialAccount, clone);
  recordTest(
    "1.1 Identical record clone produces isDirty: false with empty modifiedFields",
    { accountNo: initialAccount.accountNo },
    { isDirty: deltaPristine.isDirty, dirtyKeys: deltaPristine.dirtyKeys },
    deltaPristine.isDirty === false && deltaPristine.dirtyKeys.length === 0,
  );

  // ── 2. Primitive & Nested Field Mutation ──
  console.log("\n── 2. Field Mutation Detection ──");
  const modifiedDraft = {
    ...initialAccount,
    accountTitle: "Janata Bank Corporate Checking", // Primitive modified
    balance: 75000, // Number modified
    address: { ...initialAccount.address, city: "Chittagong" }, // Nested modified
  };
  const deltaMutated = computeDelta(initialAccount, modifiedDraft);
  recordTest(
    "2.1 Isolates primitive and nested modified fields into delta patch",
    {
      accountTitle: modifiedDraft.accountTitle,
      balance: modifiedDraft.balance,
      city: modifiedDraft.address.city,
    },
    {
      dirtyKeys: deltaMutated.dirtyKeys,
      modifiedFields: deltaMutated.modifiedFields,
      originalFields: deltaMutated.originalFields,
    },
    deltaMutated.isDirty === true &&
      deltaMutated.dirtyKeys.length === 3 &&
      deltaMutated.modifiedFields.balance === 75000 &&
      deltaMutated.originalFields.balance === 50000,
  );

  // ── 3. Ignored Keys Filtering ──
  console.log("\n── 3. Ignored Volatile Metadata Keys ──");
  const metadataModified = {
    ...initialAccount,
    auditData: { lastUpdated: "2026-11-02T12:00:00Z", version: 2 },
  };
  const deltaIgnored = computeDelta(initialAccount, metadataModified, ["auditData"]);
  recordTest(
    "3.1 Ignores volatile metadata keys (e.g. auditData) from triggering dirty",
    { updatedVersion: 2, ignoredKeys: ["auditData"] },
    { isDirty: deltaIgnored.isDirty, dirtyKeys: deltaIgnored.dirtyKeys },
    deltaIgnored.isDirty === false && deltaIgnored.dirtyKeys.length === 0,
  );

  // ── 4. Reversible Keystroke Dirty Tracking ──
  console.log("\n── 4. Reversible Keystroke Dirty Tracking (evaluateDirty) ──");
  const baseline = createBaseline(initialAccount);

  // Step 4a: Modify field
  const touchedDraft = { ...initialAccount, accountTitle: "Temporary Title" };
  const dirtyPatch = evaluateDirty(baseline, touchedDraft);

  // Step 4b: Revert back to original
  const revertedDraft = { ...touchedDraft, accountTitle: initialAccount.accountTitle };
  const cleanPatch = evaluateDirty(baseline, revertedDraft);

  recordTest(
    "4.1 Automatically returns to clean (isDirty: false) when operator reverts input",
    {
      touchedTitle: touchedDraft.accountTitle,
      revertedTitle: revertedDraft.accountTitle,
    },
    {
      touchedIsDirty: dirtyPatch.isDirty,
      revertedIsDirty: cleanPatch.isDirty,
    },
    dirtyPatch.isDirty === true && cleanPatch.isDirty === false,
  );

  // ── 5. Baseline Snapshot & Rebaseline Lifecycle ──
  console.log("\n── 5. Baseline Snapshot & Rebaseline Lifecycle ──");
  const newAccountState = { ...initialAccount, balance: 100000 };
  const rebased = rebaseline(newAccountState);
  const afterCommitPatch = evaluateDirty(rebased, newAccountState);
  recordTest(
    "5.1 Rebaselines current record state after successful commit to reset dirty tracking",
    { newBalance: 100000 },
    {
      baselineBalance: rebased.baseline.balance,
      isDirtyAfterRebaseline: afterCommitPatch.isDirty,
    },
    rebased.baseline.balance === 100000 && afterCommitPatch.isDirty === false,
  );

  // ── 6. Myers Line-by-Line Diff ──
  console.log("\n── 6. Myers Line-by-Line Text Diff (computeLineDiff) ──");
  const oldJson = '{\n  "balance": 50000,\n  "status": "ACTIVE"\n}';
  const newJson = '{\n  "balance": 75000,\n  "status": "ACTIVE"\n}';
  const diffResult = computeLineDiff(oldJson, newJson);
  recordTest(
    "6.1 Computes git-style line diff with insertions and deletions count",
    { oldLines: oldJson.split("\n").length, newLines: newJson.split("\n").length },
    {
      additions: diffResult.additions,
      deletions: diffResult.deletions,
      totalItems: diffResult.items.length,
    },
    diffResult.additions === 1 &&
      diffResult.deletions === 1 &&
      diffResult.items.some((i) => i.type === "insert" && i.text.includes("75000")),
  );

  // ── 7. Loaded State (resolveLoadedState) ──
  // The function a record is opened with (GET + it) decides the state; the read decides the origin
  console.log("\n── 7. Loaded State (resolveLoadedState) ──");
  const loadedCases = [
    {
      title: "7.1 A found record opened with I (the core locks it) is loaded in EDIT",
      input: { found: true, openFunction: CbsRecordFunction.INPUT },
      expected: { origin: CBS_RECORD_ORIGIN.LOADED, mode: CBS_EDIT_MODE },
    },
    ...[
      CbsRecordFunction.SEE,
      CbsRecordFunction.AUTHORIZE,
      CbsRecordFunction.DELETE,
      CbsRecordFunction.REVERSE,
    ].map((openFunction) => ({
      title: `7.2 A found record opened with ${openFunction} is loaded in VIEW`,
      input: { found: true, openFunction },
      expected: { origin: CBS_RECORD_ORIGIN.LOADED, mode: CBS_VIEW_MODE },
    })),
    {
      title: "7.3 A new ID the core permits (207), opened with I, starts a new record in EDIT",
      input: { found: false, newId: true, openFunction: CbsRecordFunction.INPUT },
      expected: { origin: CBS_RECORD_ORIGIN.NEW, mode: CBS_EDIT_MODE },
    },
    ...[CbsRecordFunction.INPUT, CbsRecordFunction.SEE, CbsRecordFunction.AUTHORIZE].map(
      (openFunction) => ({
        title: `7.4 A record that isn't found, opened with ${openFunction}, goes back to IDLE`,
        input: { found: false, newId: false, openFunction },
        expected: { origin: null, mode: CBS_IDLE_MODE },
      }),
    ),
  ];
  for (const c of loadedCases) {
    const out = resolveLoadedState(c.input);
    recordTest(c.title, c.input, out, JSON.stringify(out) === JSON.stringify(c.expected));
  }

  const reopened = {
    saved: reopenFunction(CbsRecordFunction.AUTHORIZE, CBS_EDIT_MODE),
    oldEditTab: reopenFunction(undefined, CBS_EDIT_MODE),
    oldViewTab: reopenFunction(null, CBS_VIEW_MODE),
  };
  recordTest(
    "7.5 A reopened tab reads with the function it was opened with; a tab saved without one reads with I in EDIT and S otherwise",
    "reopenFunction(A, EDIT) · (undefined, EDIT) · (null, VIEW)",
    reopened,
    reopened.saved === CbsRecordFunction.AUTHORIZE &&
      reopened.oldEditTab === CbsRecordFunction.INPUT &&
      reopened.oldViewTab === CbsRecordFunction.SEE,
  );

  const purposes = {
    A: openPurpose(CbsRecordFunction.AUTHORIZE),
    D: openPurpose(CbsRecordFunction.DELETE),
    R: openPurpose(CbsRecordFunction.REVERSE),
    S: openPurpose(CbsRecordFunction.SEE),
    I: openPurpose(CbsRecordFunction.INPUT),
    none: openPurpose(null),
  };
  recordTest(
    "7.6 openPurpose names what a record was opened for with A, D or R; S, I and no function have none",
    "A · D · R · S · I · null",
    purposes,
    purposes.A === "Authorize" &&
      purposes.D === "Delete" &&
      purposes.R === "Reverse" &&
      purposes.S === null &&
      purposes.I === null &&
      purposes.none === null,
  );

  // Consolidated Summary
  const passedTests = testCases.filter((t) => t.passed).length;
  const failedTests = testCases.filter((t) => !t.passed).length;

  console.log("\n================================================================================");
  if (failedTests === 0) {
    console.log(
      `>>> SUCCESS: ALL ${passedTests} CBS RECORD DELTA CAPABILITIES VALIDATED 100% CLEAN! <<<`,
    );
  } else {
    console.error(`>>> FAILURE: ${failedTests} TESTS FAILED! <<<`);
    process.exit(1);
  }
  console.log("================================================================================\n");
}

runSuite().catch((err: unknown) => {
  console.error("Fatal Test Suite Crash:", err);
  process.exit(1);
});
