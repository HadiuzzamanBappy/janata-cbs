/**
 * Automated Verification Suite for CBS Screen Architecture (@/lib/cbs-screen)
 *
 * Compact, Deterministic & Transparent: Tests a single focused example of EVERY
 * capability exposed by `@/lib/cbs-screen` with explicit Input and Output visualization:
 * 1. Initial Record ID Resolution (resolveInitialRecordId: prop, tab, fallback)
 * 2. Screen Mode Precedence & Resolution (resolveInitialScreenMode: query, tab, default)
 * 3. Zod-Validated Form Data Resolution (resolveInitialFormData: schema check, fallback) and the
 *    starting baseline (resolveInitialBaseline: saved, new entry, loaded record)
 * 4. More Actions Resolution & Preset Inheritance (resolveMoreActions & getDefaultMoreActions)
 * 5. Zod Issue to Tab Validation Mapping (mapZodIssuesToTabs: tab routing & message extraction)
 * 6. Workbench Popup Tab ID Generation (makePopupTabId: formatting & normalization)
 * 9. Action bar: IDLE its buttons, an open record every VIEW and EDIT one, each enabled by its row (resolveCbsActionBar)
 * 10. Record origin and open function in a docked tab (dockTabPayloadSchema)
 *
 * Usage:
 *   pnpm tsx scripts/verify/verify-cbs-screen.ts
 */

import { z } from "zod";
import { CBS_RECORD_ACTION, evaluateCbsAccess } from "@/lib/cbs-access";
import {
  clearAllWorkbenchDrafts,
  clearWorkbenchDraft,
  getDefaultMoreActions,
  getTabInstanceId,
  getWorkbenchDraft,
  makePopupTabId,
  mapZodIssuesToTabs,
  resolveCbsActionBar,
  resolveInitialBaseline,
  resolveInitialFormData,
  resolveInitialRecordId,
  resolveInitialScreenMode,
  resolveMoreActions,
  setWorkbenchDraft,
} from "@/lib/cbs-screen";
import { clientConfig } from "@/lib/core-config";
import { dockTabPayloadSchema, popupSearchParamsSchema } from "@/lib/data-schemas";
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

async function runSuite() {
  console.log("\n================================================================================");
  console.log("             CBS SCREEN ARCHITECTURE & CAPABILITY VERIFICATION                   ");
  console.log("================================================================================");
  console.log(" Architecture : Universal Screen Scaffold & Persistence (@/lib/cbs-screen)");
  console.log(" Pattern      : Single Unique Test per Screen Capability with Visible IO");
  console.log("================================================================================");

  // ── 1. Initial Record ID Resolution ──
  console.log("\n── 1. Initial Record ID Resolution (resolveInitialRecordId) ──");
  const resolvedId = resolveInitialRecordId("  acc_1001  ", "acc_default");
  recordTest(
    "1.1 Resolves explicit initialId with uppercase trimming over tab search id",
    { initialId: "  acc_1001  ", tabSearchId: "acc_default" },
    { resolvedId },
    resolvedId === "ACC_1001",
  );

  const fallbackId = resolveInitialRecordId(undefined, undefined);
  recordTest(
    "1.2 Falls back to empty string when no record ID sources are present",
    { initialId: undefined, tabSearchId: undefined },
    { resolvedId: fallbackId },
    fallbackId === "",
  );

  // ── 2. Screen Mode Precedence & Resolution ──
  console.log("\n── 2. Screen Mode Precedence & Resolution (resolveInitialScreenMode) ──");
  const modeWithId = resolveInitialScreenMode(undefined, "REC001", "IDLE");
  recordTest(
    "2.1 Defaults to VIEW when a record ID exists without a mode (the read decides the rest)",
    { tabMode: undefined, resolvedId: "REC001", fallbackMode: "IDLE" },
    { resolvedMode: modeWithId },
    modeWithId === CBS_VIEW_MODE,
  );

  const modeWithTab = resolveInitialScreenMode(CBS_EDIT_MODE, "REC001", "IDLE");
  const legacyLetter = resolveInitialScreenMode("I", "REC001", "IDLE");
  recordTest(
    "2.2 Honors a saved tab state (EDIT) over record ID presence; a saved function letter is not a state",
    { tabModes: ["EDIT", "I"], resolvedId: "REC001" },
    { modeWithTab, legacyLetter },
    modeWithTab === CBS_EDIT_MODE && legacyLetter === CBS_VIEW_MODE,
  );

  // ── 3. Zod-Validated Form Data Resolution ──
  console.log("\n── 3. Zod-Validated Form Data Resolution (resolveInitialFormData) ──");
  const userSchema = z.object({
    accountNo: z.string().min(1),
    balance: z.number().min(0),
  });
  const validData = { accountNo: "AC10001", balance: 5000 };
  const initialFallback = { accountNo: "", balance: 0 };

  const parsedValid = resolveInitialFormData(validData, userSchema, initialFallback);
  recordTest(
    "3.1 Validates and returns cached tab form data when matching Zod schema",
    { cachedData: validData },
    { resolvedData: parsedValid },
    parsedValid.accountNo === "AC10001" && parsedValid.balance === 5000,
  );

  // An unsaved work-in-progress draft is often invalid by commit rules (e.g. a new model with an
  // empty DESCRIPTION). It must survive a remount, pop-out or reload; Commit validates it later.
  const wipDraft = { accountNo: "AC10001", balance: -50 }; // Fails min(0)
  const parsedWip = resolveInitialFormData(wipDraft, userSchema, initialFallback);
  const parsedMissing = resolveInitialFormData(undefined, userSchema, initialFallback);
  recordTest(
    "3.2 Keeps an incomplete (commit-invalid) draft as-is; uses the template only when there is no draft",
    { wipDraft, noDraft: undefined },
    { resolvedWip: parsedWip, resolvedMissing: parsedMissing },
    parsedWip.accountNo === "AC10001" &&
      parsedWip.balance === -50 &&
      parsedMissing.accountNo === "" &&
      parsedMissing.balance === 0,
  );

  // A popup's tab carries only the draft (no baseline). A new record's baseline is the empty
  // record, so the draft stays dirty and is not re-read from a core that has nothing.
  const draft = { fullName: "TEST DRAFT" };
  const empty = {};
  const loaded = { fullName: "AS LOADED" };
  const baselines = {
    saved: resolveInitialBaseline(loaded, CBS_RECORD_ORIGIN.NEW, draft, empty),
    newNoBaseline: resolveInitialBaseline(undefined, CBS_RECORD_ORIGIN.NEW, draft, empty),
    loadedNoBaseline: resolveInitialBaseline(undefined, CBS_RECORD_ORIGIN.LOADED, draft, empty),
    noOriginNoDraft: resolveInitialBaseline(undefined, null, undefined, empty),
  };
  recordTest(
    "3.3 resolveInitialBaseline keeps a saved baseline; without one, a new entry starts from the empty record (its draft stays dirty) and a loaded record from its draft (until it is read)",
    { draft, empty, loaded },
    baselines,
    baselines.saved === loaded &&
      baselines.newNoBaseline === empty &&
      baselines.loadedNoBaseline === draft &&
      baselines.noOriginNoDraft === empty,
  );

  // ── 4. More Actions Resolution & Preset Inheritance ──
  console.log("\n── 4. More Actions Resolution & Preset Inheritance ──");
  const defaultActions = getDefaultMoreActions("ACCOUNT");
  const extraAction = {
    label: "Generate Statement",
    command: "GEN_STMT",
    onClick: () => {},
  };
  const mergedActions = resolveMoreActions("ACCOUNT", [extraAction]);
  recordTest(
    "4.1 Merges custom actions while preserving canonical CBS presets (Copy, Paste, SFL, SFU)",
    { extraAction: extraAction.command, basePresetsCount: defaultActions.length },
    {
      mergedTotalCount: mergedActions.length,
      firstActionCommand: mergedActions[0]?.command,
      hasSFL: mergedActions.some((a) => a.command === "SFL"),
    },
    mergedActions[0]?.command === "GEN_STMT" &&
      mergedActions.length === defaultActions.length + 1 &&
      mergedActions.some((a) => a.command === "SFL"),
  );

  // ── 5. Zod Issue to Tab Validation Mapping ──
  console.log("\n── 5. Zod Issue to Tab Validation Mapping (mapZodIssuesToTabs) ──");
  const schemaWithTabs = z.object({
    generalName: z.string().min(3, "Name must be at least 3 chars"),
    auditStamp: z.string().min(1, "Audit stamp required"),
  });
  const parseResult = schemaWithTabs.safeParse({ generalName: "A", auditStamp: "" });
  const rawIssues = !parseResult.success ? parseResult.error.issues : [];

  const mappedErrors = mapZodIssuesToTabs(rawIssues, (path) => {
    return path[0]?.toString().startsWith("general") ? "generalTab" : "auditTab";
  });
  recordTest(
    "5.1 Maps raw Zod validation issues to target CBS screen tabs with field keys",
    { issueCount: rawIssues.length },
    {
      mappedCount: mappedErrors.length,
      firstError: { tab: mappedErrors[0]?.tab, fieldKey: mappedErrors[0]?.fieldKey },
    },
    mappedErrors.length === 2 &&
      mappedErrors[0]?.tab === "generalTab" &&
      mappedErrors[1]?.tab === "auditTab",
  );

  // ── 6. Workbench Popup Tab ID Generation ──
  console.log("\n── 6. Workbench Popup Tab ID Generation (makePopupTabId) ──");
  const popupId = makePopupTabId("CUSTOMER ACCOUNT OPENING");
  recordTest(
    "6.1 Normalizes screen ID into deterministic popup tab identifier",
    { inputScreen: "CUSTOMER ACCOUNT OPENING" },
    { popupId },
    popupId === "popup-CUSTOMER_ACCOUNT_OPENING",
  );

  // ── 7. Single Tab Instance ID Resolution ──
  console.log("\n── 7. Single Tab Instance ID Resolution (getTabInstanceId) ──");
  const ssrTabId = getTabInstanceId();
  recordTest(
    "7.1 Returns empty string in SSR environment (typeof window === 'undefined')",
    { env: "node" },
    { tabId: ssrTabId },
    ssrTabId === "",
  );

  // ── 8. Popup Draft Hand-off Lifecycle ──
  console.log("\n── 8. Popup Draft Hand-off (setWorkbenchDraft / getWorkbenchDraft / clear) ──");
  const handoff = new Map<string, string>();
  const draftKey = clientConfig.storage.session.draft("popup_t8");
  const criteriaKey = clientConfig.storage.session.criteria("popup_t8");
  const globals = globalThis as unknown as Record<string, unknown>;
  globals.window = {
    sessionStorage: {
      getItem: (k: string) => handoff.get(k) ?? null,
      setItem: (k: string, v: string) => handoff.set(k, v),
      removeItem: (k: string) => handoff.delete(k),
    },
  };

  // A complex nested designer draft: form sections → fields, inquiry columns, model properties → PROP
  const designerDraft = {
    formId: "ACCOUNT,1.0.0",
    frmElements: [{ id: "sec1", title: "General", fields: [{ name: "title", colSpan: 6 }] }],
    INQSelectField: [{ fieldName: "branchCode", operand: "EQ", defaultValue: "" }],
    PROPERTIES: [{ NAME: "jointHolders", TYPE: "Array", PROP: [{ NAME: "holderName" }] }],
  };
  let hydratedRead: unknown = null;
  let fallbackRead: unknown = null;
  try {
    setWorkbenchDraft("popup_t8", designerDraft); // opener stages before window.open
    handoff.set(criteriaKey, "{}");
    hydratedRead = getWorkbenchDraft("popup_t8"); // popup first mount
    fallbackRead = getWorkbenchDraft("popup_t8"); // still staged: a fallback if the tab is lost
  } finally {
    delete globals.window;
  }
  const expected = JSON.stringify(designerDraft);
  recordTest(
    "8.1 setWorkbenchDraft stages a nested designer draft intact; reading it does not consume it",
    { draftKey, sections: 1, columns: 1, properties: "PROP[1]" },
    { hydratedRead, fallbackRead },
    JSON.stringify(hydratedRead) === expected && JSON.stringify(fallbackRead) === expected,
  );

  globals.window = {
    sessionStorage: {
      getItem: (k: string) => handoff.get(k) ?? null,
      setItem: (k: string, v: string) => handoff.set(k, v),
      removeItem: (k: string) => handoff.delete(k),
    },
  };
  try {
    clearWorkbenchDraft("popup_t8"); // the main shell received the dock
  } finally {
    delete globals.window;
  }
  recordTest(
    "8.2 clearWorkbenchDraft (on dock) removes both the form draft and the inquiry criteria",
    { keys: [draftKey, criteriaKey] },
    { remaining: [...handoff.keys()] },
    handoff.size === 0,
  );

  // Operator switch: the previous user's leftover popup hand-offs go; unrelated keys stay
  const session = clientConfig.storage.session;
  const leftover = new Map<string, string>([
    [session.draft("popup_a"), "{}"],
    [session.criteria("popup_b"), "{}"],
    [session.workbenchTabs, "{}"],
  ]);
  globals.window = {
    sessionStorage: {
      get length() {
        return leftover.size;
      },
      key: (i: number) => [...leftover.keys()][i] ?? null,
      getItem: (k: string) => leftover.get(k) ?? null,
      setItem: (k: string, v: string) => leftover.set(k, v),
      removeItem: (k: string) => leftover.delete(k),
    },
  };
  try {
    clearAllWorkbenchDrafts();
  } finally {
    delete globals.window;
  }
  recordTest(
    "8.3 clearAllWorkbenchDrafts (operator switch) removes every draft and criteria key, nothing else",
    { keys: [session.draft("popup_a"), session.criteria("popup_b"), session.workbenchTabs] },
    { remaining: [...leftover.keys()] },
    leftover.size === 1 && leftover.has(session.workbenchTabs),
  );

  // ── 9. Action bar: IDLE shows its buttons, an open record every VIEW and EDIT one, each enabled by its row ──
  console.log("\n── 9. Action Bar per State (resolveCbsActionBar) ──");
  const allRights = Object.values(CbsRecordFunction);
  const handleAll = Object.fromEntries(
    Object.values(CBS_RECORD_ACTION).map((action) => [action, () => {}]),
  );
  const barFor = (
    mode: CbsScreenMode,
    grantedRights: readonly CbsRecordFunction[],
    recordOrigin: CbsRecordOrigin | null = CBS_RECORD_ORIGIN.LOADED,
    searchVal = "REC001",
    open: { openFunction?: CbsOpenFunction; recordStatus?: string } = {},
  ) =>
    resolveCbsActionBar({
      mode,
      searchVal,
      access: evaluateCbsAccess({
        userId: "CHECKER",
        recordInputter: "MAKER",
        recordOrigin,
        mode,
        grantedRights,
        ...open,
      }),
      handlers: handleAll,
    });
  const actionsOf = (items: ReturnType<typeof barFor>) => items.map((item) => item.action);
  const shown = {
    IDLE: actionsOf(barFor(CBS_IDLE_MODE, allRights)),
    VIEW: actionsOf(barFor(CBS_VIEW_MODE, allRights)),
    EDIT: actionsOf(barFor(CBS_EDIT_MODE, allRights)),
  };
  recordTest(
    "9.1 IDLE shows Edit, View and Manage (the lookup draws Find and New ID), never with the open-record buttons; VIEW and EDIT both show every open-record button once, Return last",
    "every state, every right",
    shown,
    (() => {
      const open = [
        CBS_RECORD_ACTION.COMMIT,
        CBS_RECORD_ACTION.VALIDATE,
        CBS_RECORD_ACTION.HOLD,
        CBS_RECORD_ACTION.DELETE,
        CBS_RECORD_ACTION.VERIFY,
        CBS_RECORD_ACTION.AUTHORIZE,
        CBS_RECORD_ACTION.REVERSE,
        CBS_RECORD_ACTION.RETURN,
      ];
      return (
        JSON.stringify(shown) ===
        JSON.stringify({
          IDLE: [CBS_RECORD_ACTION.AMEND, CBS_RECORD_ACTION.LOAD, CBS_RECORD_ACTION.MANAGE],
          VIEW: open,
          EDIT: open,
        })
      );
    })(),
  );

  const enabledOf = (items: ReturnType<typeof barFor>) =>
    items.filter((item) => item.enabled).map((item) => item.action);
  const seeOnlyView = enabledOf(barFor(CBS_VIEW_MODE, [CbsRecordFunction.SEE]));
  const idleNoId = barFor(CBS_IDLE_MODE, allRights, null, "  ");
  recordTest(
    "9.2 A see-only user in VIEW can only Return; IDLE buttons wait for a record ID",
    { seeOnlyView: "rights [S]", idleNoId: "searchVal '  '" },
    { seeOnlyView, idleNoId },
    JSON.stringify(seeOnlyView) === JSON.stringify([CBS_RECORD_ACTION.RETURN]) &&
      idleNoId.every((item) => !item.enabled && item.reason === "Enter or select a Record ID"),
  );

  const commitFor = (origin: CbsRecordOrigin, right: CbsRecordFunction) =>
    barFor(CBS_EDIT_MODE, [right], origin).find((item) => item.action === CBS_RECORD_ACTION.COMMIT)
      ?.enabled;
  const commitCases = {
    newWithN: commitFor(CBS_RECORD_ORIGIN.NEW, CbsRecordFunction.INSERT_ONLY),
    newWithU: commitFor(CBS_RECORD_ORIGIN.NEW, CbsRecordFunction.UPDATE),
    loadedWithU: commitFor(CBS_RECORD_ORIGIN.LOADED, CbsRecordFunction.UPDATE),
    loadedWithN: commitFor(CBS_RECORD_ORIGIN.LOADED, CbsRecordFunction.INSERT_ONLY),
  };
  recordTest(
    "9.3 Commit needs 'N' on a new record and 'U' on a loaded one",
    ["new + N", "new + U", "loaded + U", "loaded + N"],
    commitCases,
    commitCases.newWithN === true &&
      commitCases.newWithU === false &&
      commitCases.loadedWithU === true &&
      commitCases.loadedWithN === false,
  );

  const sending = resolveCbsActionBar({
    mode: CBS_EDIT_MODE,
    submitting: true,
    access: evaluateCbsAccess({ mode: CBS_EDIT_MODE, grantedRights: allRights }),
    handlers: handleAll,
  });
  const unhandled = resolveCbsActionBar({
    mode: CBS_VIEW_MODE,
    access: evaluateCbsAccess({
      userId: "CHECKER",
      recordInputter: "MAKER",
      mode: CBS_VIEW_MODE,
      grantedRights: allRights,
    }),
    handlers: { [CBS_RECORD_ACTION.RETURN]: () => {} },
  });
  recordTest(
    "9.4 Nothing is enabled while a request is being sent, and a button the screen doesn't handle stays disabled",
    "submitting: true; handlers: Return only",
    { sending: enabledOf(sending), unhandled: enabledOf(unhandled) },
    enabledOf(sending).length === 0 &&
      JSON.stringify(enabledOf(unhandled)) === JSON.stringify([CBS_RECORD_ACTION.RETURN]),
  );

  const pendingView = barFor(CBS_VIEW_MODE, allRights, CBS_RECORD_ORIGIN.LOADED, "REC001", {
    openFunction: CbsRecordFunction.AUTHORIZE,
    recordStatus: CbsRecordStatus.INAU,
  });
  const liveEdit = barFor(CBS_EDIT_MODE, allRights, CBS_RECORD_ORIGIN.LOADED, "REC001", {
    openFunction: CbsRecordFunction.INPUT,
    recordStatus: CbsRecordStatus.LIVE,
  });
  const disabledWhy = (items: ReturnType<typeof barFor>) =>
    items.every((item) => item.enabled || Boolean(item.reason));
  recordTest(
    "9.5 A checker's VIEW of a pending record opened with 'A' enables Verify, Authorize, Reverse (reject) and Return; an EDIT of a live record opened with 'I' enables Commit, Validate and Return (not Hold); every disabled button says why",
    "VIEW: GET + A, UA; EDIT: GET + I, AU; every right",
    { pendingView: enabledOf(pendingView), liveEdit: enabledOf(liveEdit) },
    JSON.stringify(enabledOf(pendingView)) ===
      JSON.stringify([
        CBS_RECORD_ACTION.VERIFY,
        CBS_RECORD_ACTION.AUTHORIZE,
        CBS_RECORD_ACTION.REVERSE,
        CBS_RECORD_ACTION.RETURN,
      ]) &&
      JSON.stringify(enabledOf(liveEdit)) ===
        JSON.stringify([
          CBS_RECORD_ACTION.COMMIT,
          CBS_RECORD_ACTION.VALIDATE,
          CBS_RECORD_ACTION.RETURN,
        ]) &&
      disabledWhy(pendingView) &&
      disabledWhy(liveEdit),
  );

  // ── 10. A record's origin crosses into a popup and back ──
  console.log(
    "\n── 10. Record Origin Across a Popup (popupSearchParamsSchema, dockTabPayloadSchema) ──",
  );
  const dockBase = { screenId: "CUSTOMER", title: "Customer", componentName: "OpsForm" };
  const originCases = {
    new: dockTabPayloadSchema.safeParse({ ...dockBase, recordOrigin: "new" }).success,
    loaded: dockTabPayloadSchema.safeParse({ ...dockBase, recordOrigin: "loaded" }).success,
    none: dockTabPayloadSchema.safeParse({ ...dockBase, recordOrigin: null }).success,
    other: dockTabPayloadSchema.safeParse({ ...dockBase, recordOrigin: "draft" }).success,
    letterMode: dockTabPayloadSchema.safeParse({ ...dockBase, screenMode: "I" }).success,
    openInsert: dockTabPayloadSchema.safeParse({ ...dockBase, openFunction: "I" }).success,
    openNone: dockTabPayloadSchema.safeParse({ ...dockBase, openFunction: null }).success,
    openUpdate: dockTabPayloadSchema.safeParse({ ...dockBase, openFunction: "U" }).success,
  };
  recordTest(
    "10.1 dockTabPayloadSchema accepts recordOrigin new, loaded or none and an open function (S I A D R) or none; it refuses any other origin, a function letter as the state, or U as the open function",
    ["new", "loaded", "null", "draft", "screenMode I", "openFunction I / null / U"],
    originCases,
    originCases.new &&
      originCases.loaded &&
      originCases.none &&
      !originCases.other &&
      !originCases.letterMode &&
      originCases.openInsert &&
      originCases.openNone &&
      !originCases.openUpdate,
  );

  const popupOrigin = (origin?: string) =>
    popupSearchParamsSchema.parse({ tabId: "popup-CUSTOMER_1", ...(origin ? { origin } : {}) })
      .origin;
  const popupOriginCases = {
    new: popupOrigin("new"),
    loaded: popupOrigin("loaded"),
    absent: popupOrigin(),
    other: popupOrigin("draft"),
  };
  recordTest(
    "10.2 popupSearchParamsSchema carries origin new or loaded into a popup (Pop Out); without one, or with any other value, origin is undefined and the popup reads the record as before",
    ["origin=new", "origin=loaded", "no origin", "origin=draft"],
    popupOriginCases,
    popupOriginCases.new === CBS_RECORD_ORIGIN.NEW &&
      popupOriginCases.loaded === CBS_RECORD_ORIGIN.LOADED &&
      popupOriginCases.absent === undefined &&
      popupOriginCases.other === undefined,
  );

  // Consolidated Summary
  const passedTests = testCases.filter((t) => t.passed).length;
  const failedTests = testCases.filter((t) => !t.passed).length;

  console.log("\n================================================================================");
  if (failedTests === 0) {
    console.log(
      `>>> SUCCESS: ALL ${passedTests} CBS SCREEN ARCHITECTURE CAPABILITIES VALIDATED 100% CLEAN! <<<`,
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
