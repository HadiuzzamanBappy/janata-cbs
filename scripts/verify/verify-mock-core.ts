/**
 * Automated Verification Suite for the Offline REST Core (@mock/core & @mock/db)
 *
 * The mock answers the same paths and REST bodies as the core at CORE_URL; `sendToCore` calls it
 * when DATA_SOURCE=static. Each case shows its Input and Output:
 * 1. Table resolution (resolveTable: control, physical name, $UNA suffix)
 * 2. Login, logout and the bearer token (/auth/login against SC_USER; FOURZ6 / FOURZ4 refusals)
 * 3. Reads (GET + S / I / A): one record as { recordId, record }, the audit object in record; 413 when missing,
 *    207 for a free ID on GET + I
 * 4. Lists (GET + L): IDS and RECORDS, paged, filtered by idQuery
 * 5. New ID (GET + ID): next free ID, a typed candidate accepted or refused, user-defined IDs
 * 6. Inquiry search (GET + Q): queryData with lowercase operators, $UNA reads unauthorized copies
 * 7. Lifecycle: PUT N / U / H / A, DEL D, REV R, stamped from the request context
 * 8. Refusals: a pair outside CBS_REQUEST_PAIRS, an unknown table, a body read strictly
 * 9. End to end through dispatch (static): the core's record shape the screens read, any servicePath
 * 10. The core's samples (mock/db/.rawResponse/rest/*.json): each request replayed, the reply in
 *     the same envelope (status, code, message, error items, data keys) as the core's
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

  const { readFileSync } = await import("node:fs");
  const { join } = await import("node:path");
  const { mockCore } = await import("@mock/core");
  const { resolveTable } = await import("@mock/core/database-router");
  const { SC_USER } = await import("@mock/db");
  const {
    parseAuthWirePayload,
    parseFormConfig,
    parseMNU,
    parseModelConfigRecord,
    readCoreRecord,
  } = await import("@/lib/data-parsers");
  const { coreReplySchema } = await import("@/lib/data-schemas");
  const { dispatch } = await import("@/lib/infra-core");
  const { CbsControlTable, CbsCorePath, CbsRecordStatus, CoreStatus } = await import("@/types");

  console.log("\n================================================================================");
  console.log("             CBS OFFLINE REST CORE VERIFICATION (@mock/core & @mock/db)          ");
  console.log("================================================================================");

  const TOKEN = "mock-token-MAKER01";
  type Reply = ReturnType<typeof mockCore>["reply"];
  const tx = (
    requestType: string,
    recordFunction: string,
    controlName: string,
    data: Record<string, unknown> = {},
    context: Record<string, unknown> = {},
  ): Reply =>
    mockCore(
      CbsCorePath.TRANSACTION,
      {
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
      },
      TOKEN,
    ).reply;
  const dataOf = (reply: Reply) => (reply.data ?? {}) as Record<string, unknown>;
  const recordOf = (reply: Reply) => (dataOf(reply).record ?? {}) as Record<string, unknown>;
  /** The record's `auditData` stamp, one object as the core sends it; `{}` when none. */
  const stampOf = (record: Record<string, unknown> | undefined) =>
    (record?.auditData ?? {}) as Record<string, unknown>;
  const auditOf = (reply: Reply) => stampOf(recordOf(reply));
  const codeOf = (reply: Reply) => `${reply.status} ${reply.statusCode}`;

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

  // ── 2. Login, logout and the bearer token ──
  const [signOnName, user] = Object.entries(SC_USER)[0] ?? [];
  const login = mockCore(
    CbsCorePath.LOGIN,
    { username: signOnName?.toLowerCase(), password: user?.password },
    "",
  );
  const parsedLogin =
    login.reply.status === "SUCCESS" ? parseAuthWirePayload(login.reply.data) : undefined;
  const wrong = mockCore(CbsCorePath.LOGIN, { username: signOnName, password: "wrong" }, "");
  const logout = mockCore(CbsCorePath.LOGOUT, {}, parsedLogin?.token ?? "");
  const noToken = mockCore(CbsCorePath.LOGOUT, {}, "");
  const forged = mockCore(CbsCorePath.TRANSACTION, {}, "forged");
  recordTest(
    "2. Login answers the core's REST login reply (data.userId, not the sign-on name, is the session user) and issues the bearer token; a wrong password is FOURZ1 (401); logout with the token succeeds; no token is FOURZ6 (406), a token the login didn't issue FOURZ4 (404), both before the body is read; each answered with its row's HTTP status",
    { username: signOnName, wrong: "password", tokens: ["issued", "", "forged"] },
    {
      userId: parsedLogin?.currUser.userId,
      token: parsedLogin?.token,
      wrong: [codeOf(wrong.reply), wrong.httpStatus, wrong.reply.message],
      logout: [codeOf(logout.reply), logout.reply.data],
      noToken: [codeOf(noToken.reply), noToken.httpStatus],
      forged: [codeOf(forged.reply), forged.httpStatus],
    },
    parsedLogin?.currUser.userId === user?.userId &&
      parsedLogin?.currUser.userId !== signOnName &&
      parsedLogin?.token === `mock-token-${user?.userId}` &&
      login.httpStatus === 200 &&
      codeOf(wrong.reply) === "FAILED 401" &&
      wrong.httpStatus === 401 &&
      codeOf(logout.reply) === "SUCCESS 200" &&
      (logout.reply.data as { loggedOut?: boolean }).loggedOut === true &&
      codeOf(noToken.reply) === "FAILED 406" &&
      noToken.httpStatus === CoreStatus.FOURZ6.http &&
      codeOf(forged.reply) === "FAILED 404" &&
      forged.httpStatus === CoreStatus.FOURZ4.http,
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
  const freeId = tx("GET", "I", "ACCOUNT", { recordId: "AC9999" });
  const freeError = freeId.errors?.[0];
  recordTest(
    '3. GET + S answers one record as { recordId, record } with the audit object inside record (the ID upper-cased; a live record\'s stamp has status ""); the menu, model, form and inquiry configs read; a missing record is FOURZ13 (413); GET + I on a free ID is TWOZ7 (207, New ID Provided) with no data',
    "GET S ACCOUNT ac1001 · MENU.TREE · MODEL.DEFINITION · CONFIG.FORM · INQUIRY · GET S / I AC9999",
    {
      keys: Object.keys(dataOf(account)),
      configs,
      missing: [codeOf(missing), missing.message],
      freeId: [codeOf(freeId), freeId.message, freeId.data, freeError?.code],
    },
    JSON.stringify(Object.keys(dataOf(account))) === JSON.stringify(["recordId", "record"]) &&
      dataOf(account).recordId === "AC1001" &&
      auditOf(account).recordStatus === CbsRecordStatus.LIVE &&
      Object.values(configs).every((status) => status === "SUCCESS") &&
      codeOf(missing) === "FAILED 413" &&
      codeOf(freeId) === "FAILED 207" &&
      freeId.message === "New ID Provided AC9999" &&
      freeId.data === null &&
      freeError?.code === CoreStatus.TWOZ7.name,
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
    "5. GET + ID answers the next free ID; a free candidate is accepted, a taken one is TWOZ3 (203, duplicate key); a table with user-defined IDs needs one (FOURZ18, 418)",
    "ACCOUNT '' · AC7777 · AC1001 · MENU ''",
    {
      generated: newId,
      candidate: candidate.data,
      taken: codeOf(taken),
      userDefined: codeOf(userDefined),
    },
    newId.startsWith("AC") &&
      !allIds.includes(newId) &&
      dataOf(candidate).recordId === "AC7777" &&
      codeOf(taken) === "FAILED 203" &&
      codeOf(userDefined) === "FAILED 418",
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
      {
        recordId: id,
        record: {
          accountTitle: "MOCK",
          auditData: { recordStatus: CbsRecordStatus.LIVE, inputter: "FORGED" },
        },
        auditData: {},
      },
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
  const reversedId = "AC8887";
  const direct = tx(
    "PUT",
    "N",
    "ACCOUNT",
    { recordId: reversedId, record: { accountTitle: "DIRECT" } },
    { authLevel: 0 },
  );
  const reversed = tx("REV", "R", "ACCOUNT", { recordId: reversedId });
  const table = resolveTable("ACCOUNT");
  recordTest(
    '7. Lifecycle: N writes an INAU copy stamped from the context (maker, branch; never the data, a sent stamp dropped) and echoes the key; N again is TWOZ3 (203), U of nothing FOURZ13 (413); H holds (IHLD); a held copy can\'t be authorized (TWOZ1, 201); U then A goes live ("") with the checker; R rejects the pending copy; D moves the live record to the DEL bucket unchanged; with authLevel 0, N goes live at once and R stamps it REVE',
    "PUT N · GET S · N · U missing · H · A held · U · GET A · A · U · REV R · DEL D · N authLevel 0 · REV R",
    {
      ...Object.fromEntries(
        Object.entries({ ...steps, rejected, afterReject, deleted, afterDelete, direct }).map(
          ([step, r]) => [step, [r.statusCode, auditOf(r).recordStatus ?? null]],
        ),
      ),
      deletedStamp: stampOf(table?.DEL[id]).recordStatus ?? null,
      reversedStamp: stampOf(table?.DEL[reversedId]).recordStatus ?? null,
    },
    steps.insert.statusCode === 200 &&
      steps.insert.idempotencyKey === key &&
      auditOf(steps.insert).recordStatus === CbsRecordStatus.INAU &&
      auditOf(steps.insert).inputter === "MAKER01" &&
      auditOf(steps.insert).branchCode === "JB0001" &&
      auditOf(steps.insert).currNumber === 1 &&
      steps.readSee.statusCode === 200 &&
      steps.insertAgain.statusCode === 203 &&
      steps.updateMissing.statusCode === 413 &&
      auditOf(steps.hold).recordStatus === CbsRecordStatus.IHLD &&
      steps.authorizeHeld.statusCode === 201 &&
      auditOf(steps.update).recordStatus === CbsRecordStatus.INAU &&
      recordOf(steps.readAuthorize).accountTitle === "FINAL" &&
      auditOf(steps.authorize).recordStatus === CbsRecordStatus.LIVE &&
      auditOf(steps.authorize).authorizer === "CHECKER01" &&
      auditOf(steps.reject).recordStatus === CbsRecordStatus.INAU &&
      auditOf(steps.reject).currNumber === 2 &&
      rejected.statusCode === 200 &&
      auditOf(afterReject).recordStatus === CbsRecordStatus.LIVE &&
      recordOf(afterReject).accountTitle === "FINAL" &&
      deleted.statusCode === 200 &&
      afterDelete.statusCode === 413 &&
      stampOf(table?.DEL[id]).recordStatus === CbsRecordStatus.LIVE &&
      auditOf(direct).recordStatus === CbsRecordStatus.LIVE &&
      auditOf(direct).authorizer === "MAKER01" &&
      reversed.statusCode === 200 &&
      !table?.LIVE[reversedId] &&
      stampOf(table?.DEL[reversedId]).recordStatus === CbsRecordStatus.REVE,
  );

  // ── 8. Refusals ──
  const transact = (body: unknown) => mockCore(CbsCorePath.TRANSACTION, body, TOKEN).reply;
  const refusals = {
    badPair: codeOf(tx("PUT", "D", "ACCOUNT", { recordId: "AC1001" })),
    noTable: codeOf(tx("GET", "S", "NOPE", { recordId: "X" })),
    noBody: codeOf(transact(null)),
    noData: codeOf(transact({ context: {} })),
    emptyUser: transact({
      context: {
        controlName: "ACCOUNT",
        requestType: "GET",
        recordFunction: "S",
        userId: " ",
        branchCode: "JB0001",
        authLevel: "high",
      },
      data: { recordId: "AC1001" },
    }),
  };
  recordTest(
    "8. A pair outside CBS_REQUEST_PAIRS and an unknown table are FOURZ0 (400); a body without context and data objects is FOURZ16 (416); an empty mandatory field or a non-numeric authLevel is FOURZ18 (418), naming each",
    ["PUT D ACCOUNT", "GET S NOPE", "null", "{ context: {} }", "userId ' ', authLevel 'high'"],
    { ...refusals, emptyUser: [codeOf(refusals.emptyUser), refusals.emptyUser.message] },
    refusals.badPair === "FAILED 400" &&
      refusals.noTable === "FAILED 400" &&
      refusals.noBody === "FAILED 416" &&
      refusals.noData === "FAILED 416" &&
      codeOf(refusals.emptyUser) === "FAILED 418" &&
      refusals.emptyUser.message === "Mandatory field empty: userId, authLevel",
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
  const menu = await dispatch(envelope("MENU.TREE", "MENU.ONE"), TOKEN);
  const model = await dispatch(envelope(CbsControlTable.MODEL_DEFINITION, "ACCOUNT"), TOKEN);
  const form = await dispatch(envelope("CONFIG.FORM", "ACCOUNT"), TOKEN);
  const viaService = await dispatch(envelope("ACCOUNT", "AC1001", "finxurm"), TOKEN);
  const parsedMenu = parseMNU(readCoreRecord(menu.data)?.record);
  const accountModel = parseModelConfigRecord(readCoreRecord(model.data)?.record);
  const parsedForm = accountModel
    ? parseFormConfig(accountModel, readCoreRecord(form.data)?.record)
    : { success: false as const, error: "model fails its schema" };
  const serviceRecord = readCoreRecord(viaService.data);
  recordTest(
    "9. Through dispatch the replies come back as the core sends them ({ recordId, record }): the menu tree (its `menuTree` nodes) and the ACCOUNT form parse from record; a microservice's request is answered offline too",
    "dispatch GET S MENU.TREE · MODEL.DEFINITION + CONFIG.FORM ACCOUNT · ACCOUNT via finxurm",
    {
      menu: parsedMenu.success
        ? parsedMenu.data.map((node) => [node.label, node.children.length])
        : parsedMenu.error,
      form: parsedForm.success ? { layout: parsedForm.data.form !== null } : parsedForm.error,
      viaService: [viaService.status, serviceRecord?.recordId],
    },
    parsedMenu.success &&
      parsedMenu.data[0]?.label === "Operational" &&
      parsedMenu.data[0].children.length > 0 &&
      parsedForm.success &&
      parsedForm.data.form !== null &&
      viaService.status === "SUCCESS" &&
      serviceRecord?.recordId === "AC1001" &&
      "accountTitle" in serviceRecord.record,
  );

  // ── 10. The core's samples, replayed ──
  // Each sample is [request, reply, ...]. A request is replayed as it is, or with a record ID the
  // mock holds where the sample needs one it doesn't (`recordId`). The login sample's password is
  // masked, so its success is replayed with a mock user and its failure with a wrong password.
  type Json = Record<string, unknown>;
  const SAMPLES_DIR = join(process.cwd(), "mock", "db", ".rawResponse", "rest");
  const sample = (file: string): Json[] =>
    JSON.parse(readFileSync(join(SAMPLES_DIR, file), "utf8")) as Json[];
  const withId = (request: Json, recordId?: string): Json =>
    recordId ? { ...request, data: { ...(request.data as Json), recordId } } : request;
  const replays: Array<{ label: string; core: Json; mock: Reply }> = [];
  const replay = (file: string, index = 0, recordId?: string) => {
    const items = sample(file);
    const request = items[index * 2] as Json;
    replays.push({
      label: `${file}#${index}`,
      core: items[index * 2 + 1] as Json,
      mock: transact(withId(request, recordId)),
    });
  };
  replay("getSee.json", 0, "USERS");
  replay("getInsert.json", 0, "ZZ0284590");
  replay("getInsert.json", 1);
  replay("getListIds.json");
  replay("getListRecords.json");
  replay("getNewId.json");
  replay("getCustomQuery.json");
  replay("putInsert.json");
  replay("putUpdate.json");
  replay("putUpsert.json");
  const loginSample = sample("login.json");
  replays.push(
    { label: "login.json#0", core: loginSample[1] as Json, mock: login.reply },
    { label: "login.json#1", core: loginSample[2] as Json, mock: wrong.reply },
    {
      label: "logout.json#0",
      core: sample("logout.json")[1] as Json,
      mock: mockCore(CbsCorePath.LOGOUT, {}, TOKEN).reply,
    },
  );

  const keysOf = (value: unknown) =>
    value && typeof value === "object" && !Array.isArray(value) ? Object.keys(value) : [];
  const firstItem = (data: unknown) => {
    const list = (data as Json | null)?.records;
    return Array.isArray(list) ? list[0] : undefined;
  };
  /** What differs between the core's reply and the mock's: [] when the envelopes match. */
  const differences = (core: Json, mock: Reply): string[] => {
    const diffs: string[] = [];
    if (!coreReplySchema.safeParse(mock).success) diffs.push("not a core reply");
    for (const key of ["status", "statusCode", "message"] as const) {
      if (core[key] !== mock[key]) diffs.push(`${key} ${String(mock[key])} ≠ ${String(core[key])}`);
    }
    if ((core.idempotencyKey === null) !== (mock.idempotencyKey === null)) {
      diffs.push("idempotencyKey echoed differently");
    }
    if ((core.data === null) !== (mock.data === null)) diffs.push("data null differently");
    const missingKeys = (coreValue: unknown, mockValue: unknown, where: string) => {
      const mockKeys = keysOf(mockValue);
      const absent = keysOf(coreValue).filter((key) => !mockKeys.includes(key));
      if (absent.length) diffs.push(`${where} lacks ${absent.join(", ")}`);
    };
    missingKeys(core.data, mock.data, "data");
    const coreItem = firstItem(core.data);
    const mockItem = firstItem(mock.data);
    if (coreItem && mockItem) missingKeys(coreItem, mockItem, "records[0]");
    const coreErrors = Array.isArray(core.errors) ? (core.errors as Json[]) : [];
    const mockErrors = mock.errors ?? [];
    if (coreErrors.length) {
      const shape = (errors: readonly unknown[]) =>
        JSON.stringify(errors.map((error) => [keysOf(error).sort(), (error as Json).code]));
      if (shape(coreErrors) !== shape(mockErrors)) diffs.push("error items differ");
    } else if (mockErrors.length) {
      diffs.push("errors on a reply the core sends none");
    }
    return diffs;
  };
  const sampleResults = Object.fromEntries(
    replays.map(({ label, core, mock }) => [label, differences(core, mock)]),
  );
  recordTest(
    "10. The core's samples replayed (rest/*.json): every reply has the core's status, code, message, idempotency echo, error items { code, field, message } and data keys (records[0] too)",
    replays.map(({ label }) => label),
    sampleResults,
    replays.length === 13 && Object.values(sampleResults).every((diffs) => diffs.length === 0),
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
