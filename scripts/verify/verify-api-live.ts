/**
 * Live REST Core Verification Suite (read-only)
 *
 * Signs in at the live core (`CORE_URL`) and sends each request the way the browser and the proxy
 * build it: a payload factory from `@/lib/cbs-client`, the proxy's wire schema, `buildCoreRequest`
 * (user and branch from the session) and `dispatch`. It writes nothing to the core: no `PUT`,
 * `DEL`, `REV`, and no `GET` + `I` (that opens a record for input and locks it).
 * 1. Login: the reply parses into the session user (`data.userId`) and a token
 * 2. Main menu (GET + S on MENU.TREE MENU.ONE) parses into menu nodes
 * 3. Lists (GET + L): USERS IDs and records, BRANCH records into the branch directory
 * 4. New ID (GET + ID on ACCOUNT) returns a record ID
 * 5. Optional: model and form of TEST_SCREEN (GET + S on MODEL.DEFINITION and CONFIG.FORM) compile
 * 6. Optional: inquiry TEST_INQUIRY (GET + Q built from the saved inquiry, as the proxy does)
 * 7. A token the core refuses comes back with an AUTHENTICATION code (the proxy then ends the session)
 * 8. Logout at the core
 * 9. /api/proxy without a session cookie answers 401 (skipped when `pnpm dev` isn't running)
 *
 * Usage (credentials only from the environment, never in code):
 *   TEST_USERNAME=<sign-on name> TEST_PASSWORD=<password> pnpm verify:api
 *   optional: TEST_SCREEN=<model / form ID> TEST_INQUIRY=<inquiry ID>
 */

// Load environment variables from .env.local without external dependencies
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const envPath = resolve(process.cwd(), ".env.local");
if (existsSync(envPath)) {
  const content = readFileSync(envPath, "utf-8");
  for (const line of content.split("\n")) {
    const trimmed = line.trim();
    if (trimmed && !trimmed.startsWith("#") && trimmed.includes("=")) {
      const idx = trimmed.indexOf("=");
      const key = trimmed.slice(0, idx).trim();
      const val = trimmed.slice(idx + 1).trim();
      if (!process.env[key]) {
        process.env[key] = val;
      }
    }
  }
}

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

const CLIENT_IP = "127.0.0.1";

async function runSuite() {
  const username = process.env.TEST_USERNAME?.trim();
  const password = process.env.TEST_PASSWORD;
  if (!username || !password) {
    console.error(
      "Set TEST_USERNAME and TEST_PASSWORD (a test user of the live core) to run this.",
    );
    process.exit(1);
  }

  const { serverConfig } = await import("@/lib/core-config/server");
  const { buildOperationalForm, cbs } = await import("@/lib/cbs-client");
  const { cbsWirePayloadSchema, isReplyDone, modelConfigRecordSchema, requestRecordId } =
    await import("@/lib/data-schemas");
  const { CoreOutcome, coreOutcome } = await import("@/types");
  const {
    parseAuthWirePayload,
    parseBranchDirectory,
    parseMNU,
    readCoreRecord,
    readCoreRecordIds,
    readCoreRecords,
  } = await import("@/lib/data-parsers");
  const { dispatch } = await import("@/lib/infra-core");
  const { restLogin, restLogout } = await import("@/lib/infra-core/rest-client");
  const { buildCoreRequest } = await import("../../src/app/api/_lib/core-request");
  const { resolveInquiryRequest } = await import("../../src/app/api/_lib/inquiry");
  type Payload = ReturnType<typeof cbs.branch.list>;

  console.log("\n================================================================================");
  console.log("             CBS LIVE REST CORE VERIFICATION (read-only)                         ");
  console.log("================================================================================");
  console.log(` Data Source : ${serverConfig.dataSource.toUpperCase()}`);
  console.log(` Core URL    : ${serverConfig.core.url}`);
  console.log(` Channel     : ${serverConfig.core.channel}`);
  console.log("================================================================================");

  // ── 1. Login ──
  console.log("\n── 1. Login (POST CORE_URL/auth/login) ──");
  let login: ReturnType<typeof parseAuthWirePayload> | undefined;
  try {
    const reply = await restLogin({ username, password });
    login = isReplyDone(reply) ? parseAuthWirePayload(reply.data) : undefined;
    recordTest(
      "1.1 The core signs the user in; the reply parses into the session user (data.userId) and a token",
      { username },
      {
        status: reply.status,
        statusCode: reply.statusCode,
        userId: login?.currUser.userId,
        branchCode: login?.currUser.branchCode,
        hasToken: Boolean(login?.token),
      },
      Boolean(login?.currUser.userId && login.token),
      isReplyDone(reply) ? undefined : (reply.message ?? undefined),
    );
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    recordTest("1.1 The core signs the user in", { username }, { error: message }, false, message);
  }
  if (!login) return finish();

  const { currUser, token } = login;
  const now = Date.now();
  const session = { userId: currUser.userId, token, currUser, createdAt: now, lastActiveAt: now };

  /** Sends one payload as the proxy would; returns the reply's data as sent, or undefined on failure. */
  async function send(title: string, payload: Payload, check: (data: unknown) => unknown) {
    const wire = cbsWirePayloadSchema.safeParse(payload);
    if (!wire.success) {
      recordTest(title, payload, { wireRefused: wire.error.issues }, false);
      return undefined;
    }
    const reply = await dispatch(buildCoreRequest(session, wire.data, CLIENT_IP), token);
    const summary = check(reply.data);
    recordTest(
      title,
      `${wire.data.context.requestType} ${wire.data.context.recordFunction} ${wire.data.context.controlName ?? ""} ${requestRecordId(wire.data)}`.trim(),
      { status: reply.status, statusCode: reply.statusCode, result: summary },
      isReplyDone(reply) && Boolean(summary),
      isReplyDone(reply) ? undefined : reply.message,
    );
    return isReplyDone(reply) ? reply.data : undefined;
  }
  const recordsOf = (data: unknown) => readCoreRecords(data).length;

  // ── 2. Main menu ──
  console.log("\n── 2. Main Menu (GET + S on MENU.TREE) ──");
  await send(
    "2.1 The main menu MENU.ONE parses into its menuTree nodes",
    cbs.menuTree.get(),
    (data) => {
      const menu = parseMNU(readCoreRecord(data)?.record);
      const real = menu.success && menu.data.some((n) => n.children.length > 0 || n.command);
      return real ? { groups: menu.data.length, first: menu.data[0]?.label } : null;
    },
  );

  // ── 3. Lists ──
  console.log("\n── 3. Lists (GET + L) ──");
  const users = cbs.model("USERS");
  await send("3.1 USERS IDs: one page of record IDs", users.searchIds({ perPage: 10 }), (data) => {
    const ids = readCoreRecordIds(data);
    return ids.length > 0 ? { ids: ids.length } : null;
  });
  await send("3.2 USERS records: one page of whole records", users.list({ perPage: 10 }), (data) =>
    recordsOf(data) > 0 ? { records: recordsOf(data) } : null,
  );
  await send("3.3 BRANCH records parse into the branch directory", cbs.branch.list(), (data) => {
    const branches = parseBranchDirectory(data);
    return branches.length > 0 ? { branches: branches.length } : null;
  });

  // ── 4. New ID ──
  console.log("\n── 4. New ID (GET + ID) ──");
  await send(
    "4.1 ACCOUNT: the core returns a new record ID",
    cbs.model("ACCOUNT").getNewId(),
    (data) => {
      const recordId = (data as { recordId?: unknown } | null)?.recordId;
      return typeof recordId === "string" && recordId.trim() ? { recordId } : null;
    },
  );

  // ── 5. Model and form of one screen (optional) ──
  const screen = process.env.TEST_SCREEN?.trim().toUpperCase();
  if (screen) {
    console.log(
      `\n── 5. Model and Form of ${screen} (GET + S on MODEL.DEFINITION and CONFIG.FORM) ──`,
    );
    const model = await send(
      `5.1 MODEL.DEFINITION ${screen} is read`,
      cbs.modelConfig.get(screen),
      (d) => (readCoreRecord(d) ? { read: true } : null),
    );
    const form = await send(`5.2 CONFIG.FORM ${screen} is read`, cbs.formConfig.get(screen), (d) =>
      readCoreRecord(d) ? { read: true } : null,
    );
    // The browser's own path: parseFormConfig, then compileFormSpec (buildOperationalForm)
    let compiled: { sections: number } | { error: string } = { error: "model or form not read" };
    const modelRecord = modelConfigRecordSchema.safeParse(readCoreRecord(model)?.record);
    const formRecord = readCoreRecord(form)?.record;
    if (modelRecord.success && formRecord) {
      try {
        const spec = buildOperationalForm(screen, modelRecord.data, formRecord);
        compiled = { sections: spec.frmElements.sections.length };
      } catch (err: unknown) {
        compiled = { error: err instanceof Error ? err.message : String(err) };
      }
    }
    recordTest(
      `5.3 The model and form of ${screen} compile into the operational form`,
      { screen },
      compiled,
      "sections" in compiled && compiled.sections > 0,
    );
  } else {
    console.log("\n── 5. Model and form: skipped (set TEST_SCREEN to a model / form ID) ──");
  }

  // ── 6. Inquiry (optional) ──
  const inquiryId = process.env.TEST_INQUIRY?.trim().toUpperCase();
  if (inquiryId) {
    console.log(`\n── 6. Inquiry ${inquiryId} (GET + Q) ──`);
    const wire = cbsWirePayloadSchema.parse(cbs.inquiry.executeQuery(inquiryId));
    const resolved = await resolveInquiryRequest(
      buildCoreRequest(session, wire, CLIENT_IP),
      (request) => dispatch(request, token),
    );
    const reply = resolved.ok ? await dispatch(resolved.request, token) : undefined;
    recordTest(
      `6.1 Inquiry ${inquiryId}: the search built from the saved inquiry returns a page`,
      { inquiryId },
      resolved.ok
        ? { status: reply?.status, statusCode: reply?.statusCode, rows: recordsOf(reply?.data) }
        : resolved,
      reply !== undefined && isReplyDone(reply),
      resolved.ok ? reply?.message : resolved.message,
    );
  } else {
    console.log("\n── 6. Inquiry: skipped (set TEST_INQUIRY to an inquiry ID) ──");
  }

  // ── 7. A token the core refuses ──
  console.log("\n── 7. Refused Token ──");
  const menuWire = cbsWirePayloadSchema.parse(cbs.menuTree.get());
  const refused = await dispatch(buildCoreRequest(session, menuWire, CLIENT_IP), "not-a-token");
  recordTest(
    "7.1 A token the core refuses comes back with an AUTHENTICATION code (404 token not valid, 403 expired...), so the proxy ends the session",
    "GET S MENU.TREE MENU.ONE with a made-up token",
    { status: refused.status, statusCode: refused.statusCode, message: refused.message },
    coreOutcome(refused.statusCode) === CoreOutcome.SESSION_ENDED,
  );

  // ── 8. Logout ──
  console.log("\n── 8. Logout (POST CORE_URL/auth/logout) ──");
  try {
    const out = await restLogout(token);
    recordTest(
      "8.1 The core signs the user out",
      "the session's token",
      { status: out.status, statusCode: out.statusCode, message: out.message },
      isReplyDone(out),
      isReplyDone(out) ? undefined : (out.message ?? undefined),
    );
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    recordTest("8.1 The core signs the user out", "token", { error: message }, false, message);
  }

  // ── 9. /api/proxy (needs `pnpm dev`) ──
  console.log("\n── 9. /api/proxy Without a Session ──");
  try {
    const probe = await fetch("http://localhost:3000/api/proxy", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(cbs.branch.list()),
      signal: AbortSignal.timeout(2000),
    });
    recordTest(
      "9.1 /api/proxy refuses a request without a session cookie with 401",
      "POST http://localhost:3000/api/proxy, no cookie",
      { httpStatus: probe.status },
      probe.status === 401,
    );
  } catch {
    console.log(
      "       ℹ The dev server (http://localhost:3000) is offline: start it with pnpm dev.",
    );
  }

  finish();
}

function finish() {
  const failed = testCases.filter((t) => !t.passed).length;
  console.log("\n================================================================================");
  if (failed === 0 && testCases.length > 0) {
    console.log(`>>> SUCCESS: ALL ${testCases.length} LIVE CORE CHECKS PASSED <<<`);
    console.log(
      "================================================================================\n",
    );
    return;
  }
  console.error(`>>> FAILURE: ${failed} OF ${testCases.length} LIVE CORE CHECKS FAILED <<<`);
  console.log("================================================================================\n");
  process.exit(1);
}

runSuite().catch((err: unknown) => {
  console.error("Fatal API Verification Suite Crash:", err);
  process.exit(1);
});
