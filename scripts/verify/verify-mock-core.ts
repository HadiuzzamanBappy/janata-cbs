/**
 * Automated Verification Suite for the Offline REST Core (@mock/core & @mock/db)
 *
 * The mock answers the same paths and REST bodies as the core at CORE_URL; `sendToCore` calls it
 * when DATA_SOURCE=static. Each case shows its Input and Output:
 * 1. Table resolution (resolveTable: control, physical name, $UNA suffix)
 * 2. Login and logout (/auth/login against SC_USER, the REST login reply; /auth/logout)
 * 3. Reads (GET + S / A): one record as { recordId, record, auditData }; config records read
 * 4. Lists (GET + L): IDS and RECORDS, paged, filtered by idQuery
 * 5. New ID (GET + ID): next free ID, a typed candidate accepted or refused, user-defined IDs
 * 6. Inquiry search (GET + Q): queryData with lowercase operators, $UNA reads unauthorized copies
 * 7. Lifecycle: PUT N / U / H / A, DEL D, REV R, stamped from the request context
 * 8. Refusals: a pair outside CBS_REQUEST_PAIRS, an unknown table
 * 9. End to end through dispatch (static): flat replies the screens read, any servicePath
 *
 * Usage:
 *   pnpm tsx scripts/verify/verify-mock-core.ts
 */

// Pre-empt server-only in require.cache for standalone Node / tsx execution
try {
  const serverOnlyPath = require.resolve("server-only");
  require.cache[serverOnlyPath] = {
    id: serverOnlyPath,
    filename: serverOnlyPath,
    loaded: true,
    exports: {},
    children: [],
    path: "",
    paths: [],
  } as unknown as NodeModule;
} catch {
  // Ignore if not resolvable
}

export {};

interface TestCase {
  title: string;
  input: unknown;
  output: unknown;
  passed: boolean;
}

const testCases: TestCase[] = [];

function recordTest(title: string, input: unknown, output: unknown, condition: boolean) {
  testCases.push({ title, input, output, passed: condition });
  const statusTag = condition ? "\x1b[32m✔ [PASS]\x1b[0m" : "\x1b[31m✖ [FAIL]\x1b[0m";
  console.log(`\n${statusTag} ${title}`);
  console.log(`       Input  : ${typeof input === "string" ? input : JSON.stringify(input)}`);
  console.log(`       Output : ${typeof output === "string" ? output : JSON.stringify(output)}`);
}

async function runSuite() {
  // The env is read once, at start-up: offline mode before core-config loads
  process.env.DATA_SOURCE = "static";
  process.env.CACHE_ENABLED = "false";

  const { mockCore } = await import("@mock/core");
  const { resolveTable } = await import("@mock/core/database-router");
  const { SC_USER } = await import("@mock/db");
  const { parseAuthWirePayload, parseFormConfig, parseMNU, parseModelConfigRecord } = await import(
    "@/lib/data-parsers"
  );
  const { dispatch } = await import("@/lib/infra-core");
  const { CbsControlTable, CbsCorePath } = await import("@/types");

  console.log("\n================================================================================");
  console.log("             CBS OFFLINE REST CORE VERIFICATION (@mock/core & @mock/db)          ");
  console.log("================================================================================");

  type Reply = ReturnType<typeof mockCore>;
  const tx = (
    requestType: string,
    recordFunction: string,
    controlName: string,
    data: Record<string, unknown> = {},
    context: Record<string, unknown> = {},
  ): Reply =>
    mockCore(CbsCorePath.TRANSACTION, {
      context: {
        controlName,
        servicePath: "default",
        requestType,
        recordFunction,
        userId: "MAKER01",
        branchCode: "JB0001",
        authLevel: 1,
        channel: "web-client",
        ...context,
      },
      data,
    });
  const dataOf = (reply: Reply) => (reply.data ?? {}) as Record<string, unknown>;
  const auditOf = (reply: Reply) => (dataOf(reply).auditData ?? {}) as Record<string, unknown>;

  // ── 1. Table resolution ──
  const byControl = resolveTable("ACCOUNT");
  const byPhysical = resolveTable("AC_ACCOUNT");
  const byUna = resolveTable("ACCOUNT$UNA");
  recordTest(
    "1. resolveTable: a control name, its physical name and a $UNA suffix find the same table; an unknown one finds none",
    ["ACCOUNT", "AC_ACCOUNT", "ACCOUNT$UNA", "NOPE"],
    { control: byControl?.name, sameTable: byControl?.LIVE === byPhysical?.LIVE, una: byUna?.name },
    Boolean(byControl?.LIVE.AC1001) &&
      byControl?.LIVE === byPhysical?.LIVE &&
      byUna?.LIVE === byControl?.LIVE &&
      resolveTable("NOPE") === null,
  );

  // ── 2. Login and logout ──
  const [signOnName, user] = Object.entries(SC_USER)[0] ?? [];
  const login = mockCore(CbsCorePath.LOGIN, {
    username: signOnName?.toLowerCase(),
    password: user?.password,
  });
  const parsedLogin = login.status === "SUCCESS" ? parseAuthWirePayload(login.data) : undefined;
  const wrong = mockCore(CbsCorePath.LOGIN, { username: signOnName, password: "wrong" });
  const logout = mockCore(CbsCorePath.LOGOUT, {});
  recordTest(
    "2. Login answers the core's REST login reply (data.userId, not the sign-on name, is the session user); a wrong password is FAIL 401; logout succeeds",
    { username: signOnName, wrong: "password" },
    {
      userId: parsedLogin?.currUser.userId,
      token: Boolean(parsedLogin?.token),
      wrong: [wrong.status, wrong.statusCode],
      logout: [logout.status, logout.data],
    },
    parsedLogin?.currUser.userId === user?.userId &&
      parsedLogin?.currUser.userId !== signOnName &&
      Boolean(parsedLogin?.token) &&
      wrong.status === "FAIL" &&
      wrong.statusCode === 401 &&
      logout.status === "SUCCESS" &&
      (logout.data as { loggedOut?: boolean }).loggedOut === true,
  );

  // ── 3. Reads ──
  const account = tx("GET", "S", "ACCOUNT", { recordId: "ac1001" });
  const configs = {
    menu: tx("GET", "S", "MENU.TREE", { recordId: "MENU.ONE" }).status,
    model: tx("GET", "S", CbsControlTable.MODEL_DEFINITION, { recordId: "ACCOUNT" }).status,
    form: tx("GET", "S", "CONFIG.FORM", { recordId: "ACCOUNT" }).status,
    inquiry: tx("GET", "S", "INQUIRY", { recordId: "GET.BRANCH" }).status,
  };
  const missing = tx("GET", "S", "ACCOUNT", { recordId: "AC9999" });
  recordTest(
    "3. GET + S answers one record as { recordId, record, auditData } (the ID upper-cased); the menu, model, form and inquiry configs read; a missing record is RECORD_NOT_FOUND 404",
    "GET S ACCOUNT ac1001 · MENU.TREE · MODEL.DEFINITION · CONFIG.FORM · INQUIRY · AC9999",
    { keys: Object.keys(dataOf(account)), configs, missing: [missing.status, missing.statusCode] },
    dataOf(account).recordId === "AC1001" &&
      typeof dataOf(account).record === "object" &&
      !("auditData" in (dataOf(account).record as object)) &&
      auditOf(account).recStatus === "AU" &&
      Object.values(configs).every((status) => status === "SUCCESS") &&
      missing.status === "RECORD_NOT_FOUND" &&
      missing.statusCode === 404,
  );

  // ── 4. Lists ──
  const allIds = (
    tx("GET", "L", "ACCOUNT", { queryData: { listMode: "IDS" } }).data as { recordIds: string[] }
  ).recordIds;
  const page2 = tx("GET", "L", "ACCOUNT", {
    queryData: { listMode: "IDS", perPage: 1, curPage: 2 },
  });
  const records = tx("GET", "L", "ACCOUNT", {
    queryData: { listMode: "RECORDS", perPage: 2, curPage: 1 },
  });
  const filtered = tx("GET", "L", "ACCOUNT", {
    queryData: { listMode: "IDS", idQuery: "...1001..." },
  });
  const firstRecord = (dataOf(records).records as Array<Record<string, unknown>>)[0] ?? {};
  recordTest(
    "4. GET + L answers { recordIds } or { records } one page at a time; idQuery filters IDs (wildcard dots ignored)",
    "IDS all · IDS perPage 1 page 2 · RECORDS perPage 2 · IDS idQuery ...1001...",
    {
      allIds,
      page2: page2.data,
      records: (dataOf(records).records as unknown[]).length,
      filtered: filtered.data,
    },
    allIds.length > 2 &&
      JSON.stringify(page2.data) === JSON.stringify({ recordIds: [allIds[1]] }) &&
      (dataOf(records).records as unknown[]).length === 2 &&
      typeof firstRecord.recordId === "string" &&
      typeof firstRecord.record === "object" &&
      JSON.stringify(filtered.data) === JSON.stringify({ recordIds: ["AC1001"] }),
  );

  // ── 5. New ID ──
  const generated = tx("GET", "ID", "ACCOUNT", { recordId: "" });
  const candidate = tx("GET", "ID", "ACCOUNT", { recordId: "AC7777" });
  const taken = tx("GET", "ID", "ACCOUNT", { recordId: "AC1001" });
  const userDefined = tx("GET", "ID", "MENU", { recordId: "" });
  const newId = String(dataOf(generated).recordId ?? "");
  recordTest(
    "5. GET + ID answers the next free ID; a free candidate is accepted, a taken one is 409; a table with user-defined IDs needs one (400)",
    "ACCOUNT '' · AC7777 · AC1001 · MENU ''",
    {
      generated: newId,
      candidate: candidate.data,
      taken: taken.statusCode,
      userDefined: userDefined.statusCode,
    },
    newId.startsWith("AC") &&
      !allIds.includes(newId) &&
      dataOf(candidate).recordId === "AC7777" &&
      taken.statusCode === 409 &&
      userDefined.statusCode === 400,
  );

  // ── 6. Inquiry search ──
  const query = (controlName: string, queryData: unknown[], extra: Record<string, unknown> = {}) =>
    tx("GET", "Q", controlName, { inqType: "DFT", queryData, ...extra });
  const branchRows = query("ACCOUNT", [
    { queryField: "branchCode", queryOperator: "eq", queryValue: "jb1001" },
  ]);
  const branchIds = (dataOf(branchRows).records as Array<{ recordId: string }>).map(
    (r) => r.recordId,
  );
  const pendingRows = query("ACCOUNT$UNA", []);
  const pagedRows = query("ACCOUNT", [], { perPage: 1, curPage: 1 });
  recordTest(
    "6. GET + Q filters the controller's table by queryData (lowercase operators, values ignore case); $UNA reads unauthorized copies; perPage / curPage page it",
    "ACCOUNT branchCode eq jb1001 · ACCOUNT$UNA · perPage 1",
    {
      branchIds,
      pending: (dataOf(pendingRows).records as unknown[]).length,
      paged: (dataOf(pagedRows).records as unknown[]).length,
    },
    branchIds.length > 0 &&
      branchIds.every((id) => resolveTable("ACCOUNT")?.LIVE[id]?.branchCode === "JB1001") &&
      (dataOf(pendingRows).records as unknown[]).length ===
        Object.keys(resolveTable("ACCOUNT")?.INAU ?? {}).length &&
      (dataOf(pagedRows).records as unknown[]).length === 1,
  );

  // ── 7. Lifecycle ──
  const id = "AC8888";
  const key = "00000000-0000-4000-8000-000000000001";
  const steps = {
    insert: tx(
      "PUT",
      "N",
      "ACCOUNT",
      { recordId: id, record: { accountTitle: "MOCK", recInputter: "FORGED" }, auditData: {} },
      { idempotencyKey: key },
    ),
    readSee: tx("GET", "S", "ACCOUNT", { recordId: id }),
    insertAgain: tx("PUT", "N", "ACCOUNT", { recordId: id, record: {} }),
    updateMissing: tx("PUT", "U", "ACCOUNT", { recordId: "AC8889", record: {} }),
    hold: tx("PUT", "H", "ACCOUNT", { recordId: id, record: { accountTitle: "HELD" } }),
    authorizeHeld: tx("PUT", "A", "ACCOUNT", { recordId: id }, { userId: "CHECKER01" }),
    update: tx("PUT", "U", "ACCOUNT", { recordId: id, record: { accountTitle: "FINAL" } }),
    readAuthorize: tx("GET", "A", "ACCOUNT", { recordId: id }),
    authorize: tx("PUT", "A", "ACCOUNT", { recordId: id }, { userId: "CHECKER01" }),
    reject: tx("PUT", "U", "ACCOUNT", { recordId: id, record: { accountTitle: "AGAIN" } }),
  };
  const rejected = tx("REV", "R", "ACCOUNT", { recordId: id });
  const afterReject = tx("GET", "S", "ACCOUNT", { recordId: id });
  const deleted = tx("DEL", "D", "ACCOUNT", { recordId: id });
  const afterDelete = tx("GET", "S", "ACCOUNT", { recordId: id });
  const table = resolveTable("ACCOUNT");
  recordTest(
    "7. Lifecycle: N writes a UA copy stamped from the context (maker, branch; never the data) and echoes the key; N again 409, U of nothing 404; H holds; a held copy can't be authorized (409); U then A goes live with the checker; R rejects the pending copy; D deletes the live record",
    "PUT N · GET S · N · U missing · H · A held · U · GET A · A · U · REV R · DEL D",
    Object.fromEntries(
      Object.entries({ ...steps, rejected, afterReject, deleted, afterDelete }).map(([step, r]) => [
        step,
        [r.statusCode, auditOf(r).recStatus ?? null],
      ]),
    ),
    steps.insert.statusCode === 200 &&
      steps.insert.idempotencyKey === key &&
      auditOf(steps.insert).recStatus === "UA" &&
      auditOf(steps.insert).recInputter === "MAKER01" &&
      auditOf(steps.insert).recBranchCode === "JB0001" &&
      steps.readSee.statusCode === 200 &&
      steps.insertAgain.statusCode === 409 &&
      steps.updateMissing.statusCode === 404 &&
      auditOf(steps.hold).recStatus === "HLD" &&
      steps.authorizeHeld.statusCode === 409 &&
      auditOf(steps.update).recStatus === "UA" &&
      (dataOf(steps.readAuthorize).record as Record<string, unknown>).accountTitle === "FINAL" &&
      auditOf(steps.authorize).recStatus === "AU" &&
      auditOf(steps.authorize).recAuthorizer === "CHECKER01" &&
      auditOf(steps.reject).recStatus === "UA" &&
      rejected.statusCode === 200 &&
      auditOf(afterReject).recStatus === "AU" &&
      deleted.statusCode === 200 &&
      afterDelete.statusCode === 404 &&
      auditOf({ ...deleted, data: table?.DEL[id] ?? {} }).recStatus === "DEL",
  );

  // ── 8. Refusals ──
  const badPair = tx("PUT", "D", "ACCOUNT", { recordId: "AC1001" });
  const noTable = tx("GET", "S", "NOPE", { recordId: "X" });
  recordTest(
    "8. A pair outside CBS_REQUEST_PAIRS is FAIL 400; an unknown table is RECORD_NOT_FOUND 404",
    ["PUT D ACCOUNT", "GET S NOPE"],
    {
      badPair: [badPair.status, badPair.statusCode],
      noTable: [noTable.status, noTable.statusCode],
    },
    badPair.status === "FAIL" && badPair.statusCode === 400 && noTable.statusCode === 404,
  );

  // ── 9. End to end through dispatch (DATA_SOURCE=static) ──
  const envelope = (controlName: string, recordId: string, servicePath = "default") => ({
    servicePath,
    requestType: "GET",
    controlName,
    recordFunction: "S",
    recordId,
    branchCode: "JB0001",
    authLevel: 1,
    userId: "MAKER01",
    channel: "web-client",
    clientIp: "10.0.0.7",
    dateTime: "2026-12-10T10:00:00+06:00",
    data: {},
  });
  const menu = await dispatch(envelope("MENU.TREE", "MENU.ONE"), "mock-token");
  const model = await dispatch(envelope(CbsControlTable.MODEL_DEFINITION, "ACCOUNT"), "mock-token");
  const form = await dispatch(envelope("CONFIG.FORM", "ACCOUNT"), "mock-token");
  const viaService = await dispatch(envelope("ACCOUNT", "AC1001", "finxurm"), "mock-token");
  const parsedMenu = parseMNU(menu.data);
  const accountModel = parseModelConfigRecord(model.data);
  const parsedForm = accountModel
    ? parseFormConfig(accountModel, form.data)
    : { success: false as const, error: "model fails its schema" };
  recordTest(
    "9. Through dispatch the replies come back flat: the menu tree (its `menuTree` nodes, not the record) and the ACCOUNT form parse; a microservice's request is answered offline too",
    "dispatch GET S MENU.TREE · MODEL.DEFINITION + CONFIG.FORM ACCOUNT · ACCOUNT via finxurm",
    {
      menu: parsedMenu.success
        ? parsedMenu.data.map((node) => [node.label, node.children.length])
        : parsedMenu.error,
      form: parsedForm.success ? { layout: parsedForm.data.form !== null } : parsedForm.error,
      viaService: [
        viaService.status,
        (viaService.data as Record<string, unknown> | null)?.recordId,
      ],
    },
    parsedMenu.success &&
      parsedMenu.data[0]?.label === "Operational" &&
      parsedMenu.data[0].children.length > 0 &&
      parsedForm.success &&
      parsedForm.data.form !== null &&
      viaService.status === "SUCCESS" &&
      (viaService.data as Record<string, unknown>).recordId === "AC1001" &&
      "accountTitle" in (viaService.data as object),
  );

  // ── Summary ──
  const failed = testCases.filter((t) => !t.passed).length;
  console.log("\n================================================================================");
  if (failed > 0) {
    console.error(`>>> FAILURE: ${failed} OF ${testCases.length} MOCK CORE TESTS FAILED! <<<`);
    console.log(
      "================================================================================\n",
    );
    process.exit(1);
  }
  console.log(`>>> SUCCESS: ALL ${testCases.length} MOCK CORE TESTS PASSED 100% CLEAN! <<<`);
  console.log("================================================================================\n");
}

runSuite().catch((err: unknown) => {
  console.error("Fatal Test Suite Crash:", err);
  process.exit(1);
});
