/**
 * Automated Verification Suite for CBS Micro-Client Gateway (@/lib/cbs-client)
 *
 * Compact, Deterministic & Transparent: Tests a single focused example of EVERY
 * capability exposed by the canonical `cbs` facade with explicit Input and Output visualization:
 * 1. cbs.model(control) - one method per request pair (get, list, searchIds, getNewId, insert,
 *    update, hold, authorize, delete, reverse); lists send queryData with lookupPageSize
 * 2. cbs.branch, cbs.control, cbs.menu, cbs.menuTree (the main menu is MENU.ONE)
 * 3. cbs.modelConfig, cbs.formConfig, cbs.inquiryConfig - the same verbs on the config tables
 * 4. cbs.inquiry - Runtime inquiry search (GET + Q)
 * 6. cbs.send - Universal transport dispatcher (pre-flight validation, HTTP dispatch, 401 handling, cancellation,
 *    single notification per failure, one toast per outcome of the core's code), and form loading
 *    (one CONFIG.FORM read per form, no model-only form)
 *
 * Usage:
 *   pnpm tsx scripts/verify/verify-cbs-client.ts
 */

import { z } from "zod";
import { cbs, cbsQueries } from "@/lib/cbs-client";
import { registerCommandAdapter } from "@/lib/cbs-command";
import { clientConfig } from "@/lib/core-config";
import { buildCoreReply, type CbsWirePayload, type CoreReply } from "@/lib/data-schemas";
import {
  CBS_MAIN_MENU_ID,
  CBS_OPEN_FUNCTIONS,
  CbsControlTable,
  CbsListMode,
  CbsRecordFunction,
  CbsRequestType,
  CoreStatus,
  isAllowedPair,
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
  console.log("             CBS CLIENT WIRE FACTORY & TRANSPORT VERIFICATION                   ");
  console.log("================================================================================");
  console.log(" Architecture : Universal Micro-Client Facade (@/lib/cbs-client)");
  console.log(" Pattern      : Single Unique Test per Client Capability with Visible Wire IO");
  console.log("================================================================================");

  // --- 1. cbs.model (one method per pair of CBS_REQUEST_PAIRS) ---
  console.log("\n── 1. Universal Model Engine (cbs.model) ──");
  const account = cbs.model("ACCOUNT");
  const sampleIdemUuid = "550e8400-e29b-41d4-a716-446655440000";
  const draft = { title: "Savings A/C" };
  const pairOf = (p: CbsWirePayload) => `${p.requestType} ${p.recordFunction}`;
  const inPairs = (p: CbsWirePayload) => isAllowedPair(p.requestType, p.recordFunction);

  const methods = {
    get: account.get(" 10001 "),
    getNewId: account.getNewId(),
    insert: account.insert(draft, { recordId: "10001", idempotencyKey: sampleIdemUuid }),
    update: account.update(draft, { recordId: "10001", idempotencyKey: sampleIdemUuid }),
    hold: account.hold("10001", draft),
    authorize: account.authorize("10001"),
    delete: account.delete("10001"),
    reverse: account.reverse("10001"),
  };
  const sent = Object.fromEntries(Object.entries(methods).map(([name, p]) => [name, pairOf(p)]));
  recordTest(
    "1.1 Each factory method sends its pair from CBS_REQUEST_PAIRS: get GET S, getNewId GET ID, insert PUT N, update PUT U, hold PUT H, authorize PUT A, delete DEL D, reverse REV R",
    Object.keys(methods),
    sent,
    Object.values(methods).every(inPairs) &&
      JSON.stringify(sent) ===
        JSON.stringify({
          get: "GET S",
          getNewId: "GET ID",
          insert: "PUT N",
          update: "PUT U",
          hold: "PUT H",
          authorize: "PUT A",
          delete: "DEL D",
          reverse: "REV R",
        }) &&
      methods.get.recordId === "10001" &&
      !("save" in account) &&
      !("upsert" in account),
  );

  const opened = Object.fromEntries(
    CBS_OPEN_FUNCTIONS.map((fn) => [fn, account.get("10001", { recordFunction: fn })]),
  );
  const openedPairs = Object.fromEntries(Object.entries(opened).map(([fn, p]) => [fn, pairOf(p)]));
  recordTest(
    "1.1b get opens a record with a function: GET + S (the default), I (for input), A, D or R; each is an allowed pair",
    CBS_OPEN_FUNCTIONS,
    openedPairs,
    Object.values(opened).every(inPairs) &&
      JSON.stringify(openedPairs) ===
        JSON.stringify({ S: "GET S", I: "GET I", A: "GET A", D: "GET D", R: "GET R" }) &&
      cbs.menuTree.get("TREE.OPS", { recordFunction: CbsRecordFunction.INPUT }).recordFunction ===
        CbsRecordFunction.INPUT,
  );

  recordTest(
    "1.2 Saves and holds send the whole record they were given, with the caller's idempotency key; reads and ID actions send no data",
    "insert / update / hold vs get / authorize / delete / reverse",
    {
      insert: methods.insert.data,
      update: methods.update.data,
      hold: methods.hold.data,
      key: methods.update.idempotencyKey,
    },
    methods.insert.data === draft &&
      methods.update.data === draft &&
      methods.hold.data === draft &&
      methods.update.idempotencyKey === sampleIdemUuid &&
      [methods.get, methods.authorize, methods.delete, methods.reverse].every(
        (p) => p.data === undefined,
      ),
  );

  const listDefault = account.list();
  const listPaged = account.list({ idQuery: " ac1 ", perPage: 50, curPage: 3 });
  const idSearch = account.searchIds({ idQuery: "100" });
  recordTest(
    "1.3 list and searchIds are GET L with queryData { listMode, idQuery, perPage, curPage }: all four keys always, perPage defaulting to lookupPageSize",
    [
      "list()",
      'list({ idQuery: " ac1 ", perPage: 50, curPage: 3 })',
      'searchIds({ idQuery: "100" })',
    ],
    { listDefault: listDefault.data, listPaged: listPaged.data, idSearch: idSearch.data },
    [listDefault, listPaged, idSearch].every((p) => pairOf(p) === "GET L" && p.recordId === "") &&
      JSON.stringify(listDefault.data) ===
        JSON.stringify({
          queryData: {
            listMode: CbsListMode.RECORDS,
            idQuery: "",
            perPage: clientConfig.lookupPageSize,
            curPage: 1,
          },
        }) &&
      JSON.stringify(listPaged.data) ===
        JSON.stringify({
          queryData: { listMode: CbsListMode.RECORDS, idQuery: "AC1", perPage: 50, curPage: 3 },
        }) &&
      JSON.stringify(idSearch.data) ===
        JSON.stringify({
          queryData: {
            listMode: CbsListMode.IDS,
            idQuery: "100",
            perPage: clientConfig.lookupPageSize,
            curPage: 1,
          },
        }),
  );

  // --- 2. System Directories (branch, control, menu, menuTree) ---
  console.log("\n── 2. System Directory & Navigation Models ──");
  recordTest(
    "2.1 cbs.branch, cbs.control, cbs.menu: pre-bound to their tables",
    "controlName of each",
    {
      branch: cbs.branch.list().controlName,
      control: cbs.control.controlName,
      menu: cbs.menu.list().controlName,
    },
    cbs.branch.list().controlName === CbsControlTable.BRANCH &&
      cbs.control.controlName === CbsControlTable.CONTROL &&
      cbs.menu.list().controlName === CbsControlTable.MENU,
  );

  const mainMenu = cbs.menuTree.get();
  const namedTree = cbs.menuTree.get(" tree.ops ");
  recordTest(
    "2.2 cbs.menuTree: GET S on MENU.TREE; everyone reads the main menu MENU.ONE, the designer reads the tree it names",
    'cbs.menuTree.get() · cbs.menuTree.get(" tree.ops ")',
    { mainMenu: [pairOf(mainMenu), mainMenu.recordId], namedTree: namedTree.recordId },
    pairOf(mainMenu) === "GET S" &&
      mainMenu.controlName === CbsControlTable.MENU_TREE &&
      mainMenu.recordId === CBS_MAIN_MENU_ID &&
      namedTree.recordId === "TREE.OPS",
  );

  // --- 3. Config tables use the same verbs ---
  console.log("\n── 3. Config Tables (same verbs) ──");
  const heldModel = { TABLENAME: "BRANCH", PROPERTIES: [] };
  const configs = {
    modelGet: cbs.modelConfig.get("branch"),
    modelHold: cbs.modelConfig.hold("BRANCH", heldModel),
    formGet: cbs.formConfig.get("USER.MGT,V1"),
    formUpdate: cbs.formConfig.update({ title: "User Form" }, { recordId: "USER.MGT,V1" }),
    inquiryGet: cbs.inquiryConfig.get("TODAY.TXN.ENTRY"),
  };
  recordTest(
    "3.1 MODEL.DEFINITION, CONFIG.FORM and INQUIRY are plain model factories: GET S reads, PUT U saves, PUT H holds the draft",
    Object.keys(configs),
    Object.fromEntries(
      Object.entries(configs).map(([name, p]) => [name, [p.controlName, pairOf(p), p.recordId]]),
    ),
    configs.modelGet.controlName === CbsControlTable.MODEL_DEFINITION &&
      pairOf(configs.modelGet) === "GET S" &&
      configs.modelGet.recordId === "BRANCH" &&
      pairOf(configs.modelHold) === "PUT H" &&
      configs.modelHold.data === heldModel &&
      configs.formGet.controlName === CbsControlTable.FORM_CONFIG &&
      pairOf(configs.formGet) === "GET S" &&
      pairOf(configs.formUpdate) === "PUT U" &&
      configs.inquiryGet.controlName === CbsControlTable.INQUIRY_CONFIG &&
      pairOf(configs.inquiryGet) === "GET S",
  );

  // --- 4. Runtime Inquiries (cbs.inquiry) ---
  console.log("\n── 4. Runtime Inquiries (cbs.inquiry) ──");
  const inqRun = cbs.inquiry.executeQuery(" get.txns ", [
    { selectFieldName: "CURRENCY", selectFieldOperator: "EQ", selectFieldValue: "BDT" },
  ]);
  recordTest(
    "4.1 cbs.inquiry.executeQuery: GET Q naming the saved inquiry (recordId), with filters and curPage only",
    'cbs.inquiry.executeQuery(" get.txns ", [CURRENCY EQ BDT])',
    inqRun,
    pairOf(inqRun) === "GET Q" &&
      inqRun.recordId === "GET.TXNS" &&
      inqRun.controlName === undefined &&
      inqRun.servicePath === undefined &&
      JSON.stringify(Object.keys(inqRun.data ?? {})) ===
        JSON.stringify(["queryString", "curPage"]) &&
      inqRun.data?.curPage === 1 &&
      Array.isArray(inqRun.data?.queryString),
  );

  // --- 6. Universal Transport Dispatcher (cbs.send) ---
  console.log("\n── 6. Transport Dispatcher & Pre-Flight Validation (cbs.send) ──");

  // 6.1 Pre-Flight Validation Guard (Empty requestType + Mutation missing idempotencyKey)
  let preflightCaught = false;
  let preflightError = "";
  try {
    const invalidPayload = { requestType: "" } as unknown as CbsWirePayload;
    await cbs.send(invalidPayload, { silent: true });
  } catch (err: unknown) {
    preflightCaught = true;
    preflightError = err instanceof Error ? err.message : String(err);
  }
  let missingMutationKeyRejected = false;
  try {
    await cbs.send(account.update({ title: "Missing Key" }, { recordId: "10001" }), {
      silent: true,
    });
  } catch {
    missingMutationKeyRejected = true;
  }
  recordTest(
    "6.1 cbs.send: Fails fast on malformed payload or mutation missing UUIDv4 idempotencyKey",
    '{ requestType: "" } / PUT without idempotencyKey',
    { caught: preflightCaught, missingMutationKeyRejected, error: preflightError },
    preflightCaught &&
      missingMutationKeyRejected &&
      preflightError.includes("CLIENT_VALIDATION_ERROR"),
  );

  // 6.2 HTTP Mock Transport Matrix: the BFF answers every request in the core's envelope
  const originalFetch = globalThis.fetch;
  const replyBody = (status: CoreStatus, data?: unknown, message?: string) =>
    JSON.stringify(buildCoreReply(status, { data, message }));
  try {
    // A. HTTP 200 SUCCESS (Reads pass without fake keys; mutations forward caller UUIDv4)
    let capturedBody: Record<string, unknown> = {};
    globalThis.fetch = async (_url, init) => {
      capturedBody = JSON.parse(String(init?.body || "{}")) as Record<string, unknown>;
      return new Response(replyBody(CoreStatus.TWOZ0, { id: "101", balance: 500 }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    };

    const readRes = await cbs.send(account.get("101"), { silent: true });
    const mutRes = await cbs.send(
      account.update({ title: "Savings A/C" }, { recordId: "101", idempotencyKey: sampleIdemUuid }),
      { silent: true },
    );
    recordTest(
      "6.2 cbs.send: Dispatches reads without fake keys and forwards mutation UUIDv4 idempotencyKey",
      'cbs.send(account.get("101")) & cbs.send(account.update(..., { idempotencyKey }))',
      {
        idempotencyKey: capturedBody.idempotencyKey,
        readStatus: readRes.status,
        mutStatus: mutRes.status,
      },
      readRes.statusCode === 200 &&
        mutRes.statusCode === 200 &&
        capturedBody.idempotencyKey === sampleIdemUuid,
    );

    // B. Response Schema Validation
    const testSchema = z.object({ id: z.string(), balance: z.number() });
    const schemaRes = await cbs.send(account.get("101"), {
      silent: true,
      responseSchema: testSchema,
    });
    recordTest(
      "6.3 cbs.send: Enforces runtime type-safety with Zod responseSchema",
      "cbs.send(..., { responseSchema: z.object(...) })",
      { status: schemaRes.status, data: schemaRes.data },
      schemaRes.statusCode === 200,
    );

    // C. HTTP 401 Session Expiration
    globalThis.fetch = async () =>
      new Response(replyBody(CoreStatus.FOURZ4, undefined, "Token is not valid"), { status: 401 });

    let authCaught = false;
    let authError = "";
    try {
      await cbs.send(account.get("101"), { silent: true });
    } catch (err: unknown) {
      authCaught = true;
      authError = err instanceof Error ? err.message : String(err);
    }
    recordTest(
      "6.4 cbs.send: Intercepts 401 and cleanly raises UNAUTHORIZED exception",
      "HTTP 401 Session Expired",
      { caught: authCaught, error: authError },
      authCaught && authError === "UNAUTHORIZED",
    );

    // D. AbortSignal Cancellation
    const abortCtrl = new AbortController();
    abortCtrl.abort();
    globalThis.fetch = async () => {
      throw new DOMException("Aborted", "AbortError");
    };

    let abortCaught = false;
    let abortName = "";
    try {
      await cbs.send(account.get("101"), { silent: true, signal: abortCtrl.signal });
    } catch (err: unknown) {
      abortCaught = true;
      abortName = err instanceof DOMException ? err.name : "";
    }
    recordTest(
      "6.5 cbs.send: Supports AbortSignal without triggering false error alerts",
      "AbortSignal.abort()",
      { caught: abortCaught, errorName: abortName },
      abortCaught && abortName === "AbortError",
    );

    // E. Each failure notifies the user exactly once (no second "Network Error" toast)
    const notifications: string[] = [];
    const unregister = registerCommandAdapter({ notify: (n) => notifications.push(n.title) });
    const sendAndCount = async (options: { responseSchema?: z.ZodType<unknown> } = {}) => {
      notifications.length = 0;
      try {
        await cbs.send(account.get("101"), options);
      } catch {
        // expected: the transport rethrows after notifying
      }
      return [...notifications];
    };

    globalThis.fetch = async () => {
      throw new TypeError("fetch failed");
    };
    const networkToasts = await sendAndCount();

    globalThis.fetch = async () =>
      new Response(replyBody(CoreStatus.TWOZ0, { id: 101 }), { status: 200 });
    const schemaToasts = await sendAndCount({ responseSchema: testSchema });
    unregister();

    recordTest(
      "6.6 cbs.send: A network failure or schema mismatch notifies exactly once",
      "fetch throws TypeError; then a 200 reply that fails responseSchema",
      { networkToasts, schemaToasts },
      networkToasts.length === 1 && schemaToasts.length === 1,
    );

    // E2. A gateway's HTML error page becomes FIVEZ3 with one toast, never a parse crash
    const htmlNotices: string[] = [];
    const unregisterHtml = registerCommandAdapter({ notify: (n) => htmlNotices.push(n.title) });
    globalThis.fetch = async () =>
      new Response("<html><body>502 Bad Gateway</body></html>", { status: 502 });
    let htmlRes: { status: string; statusCode: number } | undefined;
    let htmlThrew = "";
    try {
      htmlRes = await cbs.send(account.get("101"));
    } catch (err: unknown) {
      htmlThrew = err instanceof Error ? err.message : String(err);
    }
    unregisterHtml();
    recordTest(
      "6.6b cbs.send: A reply that isn't the envelope (a gateway HTML page) is FIVEZ3 (service unavailable) naming the HTTP status, toasted once",
      "HTTP 502 with an HTML body",
      {
        status: htmlRes?.status,
        statusCode: htmlRes?.statusCode,
        message: (htmlRes as { message?: string } | undefined)?.message,
        htmlThrew,
        htmlNotices,
      },
      htmlRes?.status === "FAILED" &&
        htmlRes.statusCode === CoreStatus.FIVEZ3.code &&
        (htmlRes as { message?: string }).message === "Request failed (HTTP 502)" &&
        !htmlThrew &&
        htmlNotices.length === 1 &&
        htmlNotices[0] === "Service Unavailable",
    );

    // F. An operational form's layout is its CONFIG.FORM record (GET + S); the model is read
    // beside it, and no layout means no form (never a model-only form)
    const formLayout = {
      title: "Account Maintenance",
      frmElements: {
        sections: [
          {
            id: "sec_1",
            containerType: "card",
            fields: [{ SN: "1", NAME: "accountTitle", LABEL: "Account Title" }],
          },
        ],
      },
    };
    const runFormQuery = async (command: string, reply: CoreReply) => {
      const sent: CbsWirePayload[] = [];
      globalThis.fetch = async (_url, init) => {
        sent.push(JSON.parse(String(init?.body || "{}")) as CbsWirePayload);
        return new Response(JSON.stringify(reply), { status: 200 });
      };
      // The query ignores its context, so it runs without a QueryClient
      const query = cbsQueries.formConfig.schema(command).queryFn as unknown as () => Promise<{
        title?: string;
      }>;
      try {
        const data = await query();
        return { sent, title: data.title, error: "" };
      } catch (err: unknown) {
        return { sent, title: undefined, error: err instanceof Error ? err.message : String(err) };
      }
    };
    const withLayout = buildCoreReply(CoreStatus.TWOZ0, {
      data: { recordId: "ACCOUNT", record: formLayout },
    });

    const versioned = await runFormQuery("ACCOUNT,1.0.0", withLayout);
    const bare = await runFormQuery("ACCOUNT", withLayout);
    const trailingComma = await runFormQuery("ACCOUNT,", withLayout);
    const notFound = await runFormQuery(
      "NOPE",
      buildCoreReply(CoreStatus.FOURZ13, { message: "Record NOPE not found" }),
    );
    const oneLayoutRead = (r: { sent: CbsWirePayload[] }) =>
      r.sent.length === 1 &&
      r.sent[0].requestType === CbsRequestType.GET &&
      r.sent[0].recordFunction === CbsRecordFunction.SEE &&
      r.sent[0].controlName === CbsControlTable.FORM_CONFIG;
    recordTest(
      "6.7 cbsQueries.formConfig.schema: one GET S on CONFIG.FORM per form, keyed by the form ID; no record fails (no model-only form)",
      ["ACCOUNT,1.0.0", "ACCOUNT", "ACCOUNT,", "NOPE (not found)"],
      {
        versioned: [versioned.sent[0]?.recordId, versioned.title],
        bare: [bare.sent[0]?.recordId, bare.title],
        trailingComma: trailingComma.sent[0]?.recordId,
        notFound: notFound.error,
      },
      [versioned, bare, trailingComma, notFound].every(oneLayoutRead) &&
        versioned.sent[0].recordId === "ACCOUNT,1.0.0" &&
        bare.sent[0].recordId === "ACCOUNT" &&
        trailingComma.sent[0].recordId === "ACCOUNT" &&
        versioned.title === "Account Maintenance" &&
        bare.title === "Account Maintenance" &&
        notFound.error === 'No form "NOPE" in CONFIG.FORM. Create it in Form Design (FC).',
    );

    // G. One toast per outcome of the core's code; a free ID offered as a new record has none
    const outcomeToasts: Array<{ title: string; type?: string; description?: string }> = [];
    const unregisterOutcome = registerCommandAdapter({
      notify: (n) =>
        outcomeToasts.push({ title: n.title, type: n.type, description: n.description }),
    });
    const toastOf = async (status: CoreStatus, message = "", options = {}) => {
      outcomeToasts.length = 0;
      globalThis.fetch = async () =>
        new Response(replyBody(status, undefined, message), { status: 200 });
      await cbs.send(account.get("AC1001"), options);
      return outcomeToasts.map((toast) => `${toast.type}: ${toast.title} | ${toast.description}`);
    };
    const toasts = {
      done: await toastOf(CoreStatus.TWOZ0),
      doneAsked: await toastOf(CoreStatus.TWOZ0, "", { successMessage: "Saved" }),
      newRecord: await toastOf(CoreStatus.TWOZ7, "New ID Provided AC1001"),
      inProgress: await toastOf(CoreStatus.TWOZ4),
      notFound: await toastOf(CoreStatus.FOURZ13),
      denied: await toastOf(CoreStatus.FOURZ22, "No permission"),
      refused: await toastOf(CoreStatus.FOURZ37, "Invalid data"),
      outage: await toastOf(CoreStatus.FIVEZ0),
      silent: await toastOf(CoreStatus.FOURZ37, "Invalid data", { silent: true }),
    };
    unregisterOutcome();
    recordTest(
      "6.8 cbs.send: one toast per outcome: success only when asked; none for 207 (the screen opens a new record); 204 still processing, 413 record not found (naming the ID when the reply gives no text), 422 access denied, 437 refused, 500 service unavailable, the reply's message as the description; silent shows none",
      "TWOZ0 · TWOZ0 + successMessage · TWOZ7 · TWOZ4 · FOURZ13 · FOURZ22 · FOURZ37 · FIVEZ0 · silent",
      toasts,
      toasts.done.length === 0 &&
        JSON.stringify(toasts.doneAsked) === JSON.stringify(["success: Success | Saved"]) &&
        toasts.newRecord.length === 0 &&
        toasts.inProgress[0]?.startsWith("warning: Still Processing") === true &&
        JSON.stringify(toasts.notFound) ===
          JSON.stringify(["warning: Record Not Found | Record #AC1001 not found."]) &&
        JSON.stringify(toasts.denied) ===
          JSON.stringify(["error: Access Denied | No permission"]) &&
        JSON.stringify(toasts.refused) ===
          JSON.stringify(["error: Request Refused | Invalid data"]) &&
        toasts.outage[0]?.startsWith("error: Service Unavailable") === true &&
        toasts.outage.length === 1 &&
        toasts.silent.length === 0,
    );
  } finally {
    globalThis.fetch = originalFetch;
  }

  const passedTests = testCases.filter((t) => t.passed).length;
  const failedTests = testCases.filter((t) => !t.passed).length;

  console.log("\n================================================================================");
  if (failedTests === 0) {
    console.log(
      `>>> SUCCESS: ALL ${passedTests} CBS-CLIENT WIRE CAPABILITIES VALIDATED 100% CLEAN! <<<`,
    );
  } else {
    console.error(`>>> FAILURE: ${failedTests} TESTS FAILED! <<<`);
    process.exit(1);
  }
  console.log("================================================================================\n");
}

runSuite().catch((err) => {
  console.error("Fatal test runner error:", err);
  process.exit(1);
});
