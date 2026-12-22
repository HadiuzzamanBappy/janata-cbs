/**
 * Automated Verification Suite for the REST Transport & Dispatch (@/lib/infra-core)
 *
 * Compact, Deterministic & Transparent: Tests a single focused example of EVERY
 * capability exposed by `@/lib/infra-core` with explicit Input and Output visualization:
 * 1. Runtime Mode Check (isStaticMode: validates dataSource configuration)
 * 2. Service Routing & REST request (the core at CORE_URL, SERVICE_<NAME>_URL, { context, data }
 *    posted as the proxy built it, the core's envelope read with null as missing and error details
 *    dropped, unknown / bad / down services, bare 401 / 403)
 * 5. Inquiry resolution (resolveInquiryRequest: the search built from the saved inquiry, the
 *    branch pinned, tampering refused)
 * 6. BFF reply HTTP status (httpStatusOf) and JSON body parsing (parseJsonBody)
 *
 * Usage:
 *   pnpm tsx scripts/verify/verify-infra-core.ts
 */

import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import type { CoreContext, CoreRequest } from "@/lib/data-schemas";
import { CoreStatus } from "@/types";

// Pre-empt server-only in require.cache for standalone Node test runner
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

type Received = { url: string; auth: string; body: Record<string, unknown> };

/** The CBS reply envelope a test server answers with. */
const cbsReply = (data: unknown, extra: Record<string, unknown> = {}) =>
  JSON.stringify({
    status: "SUCCESS",
    statusCode: 200,
    message: null,
    errors: null,
    idempotencyKey: null,
    timestamp: "2026-12-10T10:00:00+06:00",
    data,
    ...extra,
  });

/**
 * Local core (`/finx/transaction`) and microservice (`/finxurm/transaction`): records what
 * dispatch() sends. The core answers by `context.controlName`: `BARE401` / `BARE403` with a
 * bare status, `TOKEN` with the core's 404 (FOURZ4, token not valid), `MISSING` with the core's
 * 413 (FOURZ13) carrying a stack trace in its error, anything else one record with nulls.
 * Any other path answers HTTP 500 text.
 */
async function startRestServer(): Promise<{
  base: string;
  received: Received[];
  close: () => void;
}> {
  const received: Received[] = [];
  const server = createServer((req, res) => {
    let raw = "";
    req.on("data", (chunk) => {
      raw += chunk;
    });
    req.on("end", () => {
      const body = JSON.parse(raw || "{}") as Record<string, unknown>;
      received.push({ url: req.url ?? "", auth: req.headers.authorization ?? "", body });
      const control = (body.context as Record<string, unknown> | undefined)?.controlName;
      const json = (status: number, text: string) => {
        res.writeHead(status, { "Content-Type": "application/json" });
        res.end(text);
      };
      if (req.url === "/finx/transaction" && (control === "BARE401" || control === "BARE403")) {
        res.writeHead(control === "BARE401" ? 401 : 403, { "Content-Type": "text/plain" });
        res.end("Refused");
      } else if (
        req.url === "/finx/transaction" &&
        (control === "TOKEN" || control === "MISSING")
      ) {
        const token = control === "TOKEN";
        json(
          token ? 401 : 404,
          cbsReply(null, {
            status: "FAILED",
            statusCode: token ? 404 : 413,
            message: token ? "Token is not valid" : "Record not found",
            errors: [
              {
                code: token ? "FOURZ4" : "FOURZ13",
                field: null,
                message: "com.jb.finx.CoreException: Record not found\n\tat com.jb.finx.Repo.find",
              },
            ],
          }),
        );
      } else if (req.url === "/finx/transaction") {
        json(
          200,
          cbsReply({
            recordId: "C1",
            record: {
              name: "ALI",
              auditData: { recordStatus: "", currNumber: 2, authorizer: null },
            },
          }),
        );
      } else if (req.url === "/finxurm/transaction") {
        json(200, cbsReply({ records: [{ recordId: "UM1", record: { fullName: "RAHIM" } }] }));
      } else {
        res.writeHead(500, { "Content-Type": "text/plain" });
        res.end("Internal Server Error");
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return { base: `http://127.0.0.1:${port}`, received, close: () => server.close() };
}

async function runSuite() {
  // The env must exist before core-config loads (it is read once, at start-up)
  const rest = await startRestServer();
  process.env.DATA_SOURCE = "rest";
  process.env.REDIS_URL = "redis://127.0.0.1:6379"; // cache on by default; no Redis runs here
  process.env.CORE_URL = `${rest.base}/finx/`;
  process.env.SERVICE_FINXURM_URL = `${rest.base}/finxurm`;
  process.env.SERVICE_FINXBAD_URL = `${rest.base}/bad`;
  process.env.SERVICE_FINXDOWN_URL = "http://127.0.0.1:1/finxdown";

  const { resolveService, serverConfig } = await import("@/lib/core-config/server");
  const { dispatch } = await import("@/lib/infra-core");
  const { isStaticMode } = await import("@/lib/infra-core/rest-client");

  console.log("\n================================================================================");
  console.log("             CBS REST TRANSPORT & DISPATCH VERIFICATION                         ");
  console.log("================================================================================");
  console.log(" Architecture : Server-Side REST Transport & Dispatch (@/lib/infra-core)");
  console.log(" Pattern      : Single Unique Test per Infra Capability with Visible IO");
  console.log("================================================================================");

  // ── 1. Runtime Mode Check ──
  console.log("\n── 1. Runtime Mode Check (isStaticMode) ──");
  const isStatic = isStaticMode();
  recordTest(
    "1.1 Checks whether runtime mode matches dataSource configuration",
    { dataSource: serverConfig.dataSource },
    { isStaticMode: isStatic },
    isStatic === (serverConfig.dataSource === "static"),
  );

  // ── 2. Service Routing & the REST request ──
  console.log("\n── 2. Service Routing & REST Request (resolveService, dispatch) ──");
  const core = resolveService("default");
  recordTest(
    "2.1 The default servicePath (any case) routes to the core over REST at CORE_URL (trailing slash stripped)",
    { servicePath: "default", CORE_URL: process.env.CORE_URL },
    core,
    core?.name === "default" &&
      core.address === `${rest.base}/finx` &&
      resolveService("Default")?.name === "default",
  );

  const urm = resolveService("FinXURM");
  recordTest(
    "2.2 SERVICE_<NAME>_URL registers NAME (any case) at its base URL",
    { FinXURM: process.env.SERVICE_FINXURM_URL },
    urm,
    urm?.name === "finxurm" && urm.address === process.env.SERVICE_FINXURM_URL,
  );

  const baseContext: CoreContext = {
    servicePath: "default",
    controlName: "CUSTOMER",
    requestType: "GET",
    recordFunction: "S",
    branchCode: "JB9999",
    authLevel: 1,
    userId: "U1",
    channel: "web-client",
    ip: "10.0.0.7",
    dateTime: "2026-12-10T10:00:00+06:00",
  };
  /** A read of record C1 on the core, with some context fields changed. */
  const readC1 = (context: Partial<CoreContext> = {}): CoreRequest => ({
    context: { ...baseContext, ...context },
    data: { recordId: "C1" },
  });
  const unknown = await dispatch(readC1({ servicePath: "finxnone" }), "tok");
  recordTest(
    "2.3 An unregistered service fails with FIVEZ3 (503, service unavailable) and is never sent to the core",
    { servicePath: "finxnone" },
    { status: unknown.status, statusCode: unknown.statusCode, message: unknown.message },
    resolveService("finxnone") === undefined &&
      unknown.status === "FAILED" &&
      unknown.statusCode === 503 &&
      rest.received.length === 0,
  );

  // One request per data shape: posted to CORE_URL + /transaction as the proxy built it
  const queryData = { listMode: "R", idQuery: "", perPage: 1000, curPage: 1 };
  const search = { inqType: "DFT", perPage: 30, curPage: 1, queryData: [] };
  const saved = { recordId: "C1", record: { name: "ALI" } };
  const shapes: Array<{
    label: string;
    requestType: string;
    recordFunction: string;
    data: Record<string, unknown>;
    write: boolean;
  }> = [
    {
      label: "GET S",
      requestType: "GET",
      recordFunction: "S",
      data: { recordId: "C1" },
      write: false,
    },
    {
      label: "GET I",
      requestType: "GET",
      recordFunction: "I",
      data: { recordId: "C1" },
      write: false,
    },
    { label: "GET L", requestType: "GET", recordFunction: "L", data: { queryData }, write: false },
    {
      label: "GET ID",
      requestType: "GET",
      recordFunction: "ID",
      data: { recordId: "" },
      write: false,
    },
    { label: "GET Q", requestType: "GET", recordFunction: "Q", data: search, write: false },
    { label: "PUT N", requestType: "PUT", recordFunction: "N", data: saved, write: true },
    { label: "PUT U", requestType: "PUT", recordFunction: "U", data: saved, write: true },
    { label: "PUT H", requestType: "PUT", recordFunction: "H", data: saved, write: true },
    {
      label: "PUT A",
      requestType: "PUT",
      recordFunction: "A",
      data: { recordId: "C1" },
      write: true,
    },
    {
      label: "DEL D",
      requestType: "DEL",
      recordFunction: "D",
      data: { recordId: "C1" },
      write: true,
    },
    {
      label: "REV R",
      requestType: "REV",
      recordFunction: "R",
      data: { recordId: "C1" },
      write: true,
    },
  ];
  const sentBodies: Record<string, unknown> = {};
  const shapeChecks: Record<string, boolean> = {};
  for (const shape of shapes) {
    const request: CoreRequest = {
      context: {
        ...baseContext,
        requestType: shape.requestType,
        recordFunction: shape.recordFunction,
        ...(shape.write && { idempotencyKey: randomUUID() }),
      },
      data: shape.data,
    };
    rest.received.length = 0;
    await dispatch(request, "tok");
    const got = rest.received[0];
    sentBodies[shape.label] = got?.body.data;
    shapeChecks[shape.label] =
      got?.url === "/finx/transaction" &&
      got.auth === "Bearer tok" &&
      JSON.stringify(got.body) === JSON.stringify(request);
  }
  recordTest(
    "2.4 The core gets the request the proxy built, { context, data } exactly as it is, at CORE_URL + /transaction with the Bearer token, for every data shape (a save or hold is { recordId, record }, with no audit block)",
    shapes.map((shape) => shape.label),
    { sentBodies, failed: Object.keys(shapeChecks).filter((label) => !shapeChecks[label]) },
    Object.values(shapeChecks).every(Boolean),
  );

  const read = await dispatch(readC1(), "tok");
  recordTest(
    "2.5 The core's envelope as it came: null idempotencyKey / message / errors read as missing, data exactly as sent (the audit block inside record, its null fields kept)",
    "core: { recordId, record: { name, auditData: { recordStatus, currNumber, authorizer: null } } }, nulls",
    read,
    read.status === "SUCCESS" &&
      read.statusCode === 200 &&
      read.idempotencyKey === undefined &&
      read.message === undefined &&
      read.errors === undefined &&
      JSON.stringify(read.data) ===
        JSON.stringify({
          recordId: "C1",
          record: {
            name: "ALI",
            auditData: { recordStatus: "", currNumber: 2, authorizer: null },
          },
        }),
  );

  rest.received.length = 0;
  const viaService = await dispatch(
    {
      context: { ...baseContext, servicePath: "FinXURM", recordFunction: "L" },
      data: { queryData },
    },
    "tok",
  );
  const toService = rest.received[0];
  recordTest(
    "2.6 A microservice gets the same request at its base URL + /transaction, servicePath as configured, Bearer token; its list comes back as sent",
    { servicePath: "FinXURM", SERVICE_FINXURM_URL: process.env.SERVICE_FINXURM_URL },
    {
      url: toService?.url,
      auth: toService?.auth,
      context: toService?.body.context,
      data: viaService.data,
    },
    toService?.url === "/finxurm/transaction" &&
      toService.auth === "Bearer tok" &&
      (toService.body.context as Record<string, unknown>).servicePath === "FinXURM" &&
      JSON.stringify(viaService.data) ===
        JSON.stringify({ records: [{ recordId: "UM1", record: { fullName: "RAHIM" } }] }),
  );

  const failureOf = async (servicePath: string, controlName = "CUSTOMER") => {
    const reply = await dispatch(readC1({ servicePath, controlName }), "tok");
    return [reply.status, reply.statusCode] as const;
  };
  const failures = {
    bad: await failureOf("finxbad"),
    down: await failureOf("finxdown"),
    bare401: await failureOf("default", "BARE401"),
    bare403: await failureOf("default", "BARE403"),
    token: await failureOf("default", "TOKEN"),
  };
  const missing = await dispatch(readC1({ controlName: "MISSING" }), "tok");
  rest.close();
  recordTest(
    "2.7 Failures, always in the core's envelope: an answer that isn't one is FIVEZ0 (500), an unreachable service FIVEZ3 (503), a bare 401 FOURZ4 (the proxy then ends the session), a bare 403 FOURZ22; the core's own refusal keeps its code (404 token not valid)",
    {
      finxbad: "HTTP 500 text",
      finxdown: "nothing listening",
      core: "bare 401, bare 403, core 404 (FOURZ4)",
    },
    failures,
    failures.bad.join() === "FAILED,500" &&
      failures.down.join() === "FAILED,503" &&
      failures.bare401.join() === "FAILED,404" &&
      failures.bare403.join() === "FAILED,422" &&
      failures.token.join() === "FAILED,404",
  );
  recordTest(
    "2.8 The core's error details (a Java stack trace in errors[].message) never leave the server: each error keeps only its code and field; the top-level message stays",
    "core: 413, errors: [{ code: FOURZ13, field: null, message: <stack trace> }]",
    missing,
    missing.statusCode === 413 &&
      missing.message === "Record not found" &&
      missing.data === undefined &&
      JSON.stringify(missing.errors) === JSON.stringify([{ code: "FOURZ13" }]),
  );

  // ── 5. Inquiry Resolution (resolveInquiryRequest: the GET + Q search sent to the core) ──
  console.log("\n── 5. Inquiry Resolution (resolveInquiryRequest) ──");
  const { resolveInquiryRequest } = await import("../../src/app/api/_lib/inquiry");
  const { inquiryPageSize } = await import("@/lib/cbs-inquiry-spec");
  const definition = {
    INQInfo: {
      controllerName: "users",
      description: "Branch users",
      showBranchWise: true,
      fixedSelection: 'branchType EQ "URBAN"',
      inqServicePath: "finxurm",
      inqType: "DFT",
    },
    INQSelectField: [
      {
        selectFieldName: "userType",
        selectFieldDisplay: "Type",
        selectFieldOperator: "EQ",
        selectFieldOperatorFixed: "EQ",
      },
      { selectFieldName: "fullName", selectFieldDisplay: "Name", selectFieldOperator: "CT" },
    ],
    INQDef: [{ fieldName: "userId", fieldDisplay: "User" }],
  };
  const loaded: CoreRequest[] = [];
  const loader = async (target: CoreRequest) => {
    loaded.push(target);
    const data = { recordId: "GET.USERS", record: definition };
    return { status: "SUCCESS" as const, statusCode: 200, data, timestamp: "" };
  };
  /** The browser's inquiry run as the proxy has it: the inquiry ID, filters and page in `data`. */
  const inqRequest = (data: Record<string, unknown>, recordId = "GET.USERS"): CoreRequest => ({
    context: {
      ...baseContext,
      controlName: "ACCOUNT",
      branchCode: "JB0001",
      recordFunction: "Q",
    },
    data: { recordId, ...data },
  });

  const resolved = await resolveInquiryRequest(
    inqRequest({
      queryString: [
        { selectFieldName: "fullName", selectFieldOperator: "CT", selectFieldValue: " ali " },
      ],
    }),
    loader,
  );
  const sentQuery = resolved.ok
    ? (resolved.request.data.queryData as Array<Record<string, string>>)
    : [];
  recordTest(
    "5.1 The search comes from the saved inquiry: GET + Q on the controller, its service and inqType, branch pin, fixed selection, operator filter (operators lowercase), page size",
    { browser: "recordId GET.USERS, controlName ACCOUNT (ignored), fullName CT ' ali '" },
    resolved,
    resolved.ok &&
      loaded[0]?.context.requestType === "GET" &&
      loaded[0]?.context.recordFunction === "S" &&
      loaded[0]?.context.controlName === "INQUIRY" &&
      loaded[0]?.context.servicePath === "default" &&
      JSON.stringify(loaded[0]?.data) === JSON.stringify({ recordId: "GET.USERS" }) &&
      resolved.request.context.requestType === "GET" &&
      resolved.request.context.recordFunction === "Q" &&
      resolved.request.context.controlName === "USERS" &&
      resolved.request.context.servicePath === "finxurm" &&
      JSON.stringify(Object.keys(resolved.request.data)) ===
        JSON.stringify(["inqType", "perPage", "curPage", "queryData"]) &&
      resolved.request.data.inqType === "DFT" &&
      // The fixture sets no paging, so one unpaged page applies
      resolved.request.data.perPage ===
        inquiryPageSize({ perpageItem: "", showPagination: false }) &&
      resolved.request.data.curPage === 1 &&
      sentQuery.map((c) => `${c.queryField} ${c.queryOperator} ${c.queryValue}`).join("; ") ===
        "branchCode eq JB0001; branchType eq URBAN; fullName ct ali",
  );

  const refusals = await Promise.all(
    [
      {
        queryString: [
          { selectFieldName: "branchCode", selectFieldOperator: "NE", selectFieldValue: "JB0001" },
        ],
      },
      {
        queryString: [
          { selectFieldName: "branchType", selectFieldOperator: "EQ", selectFieldValue: "RURAL" },
        ],
      },
      {
        queryString: [
          { selectFieldName: "userType", selectFieldOperator: "NE", selectFieldValue: "A" },
        ],
      },
      {
        queryString: [
          { selectFieldName: "salary", selectFieldOperator: "GT", selectFieldValue: "0" },
        ],
      },
      { queryString: [], perPage: 1000000 },
      { queryString: "branchCode EQ JB0002" },
    ].map((data) => resolveInquiryRequest(inqRequest(data), loader)),
  );
  recordTest(
    "5.2 Tampering is refused with FOURZ0 (invalid request), never forwarded: branch filter, fixed field, locked operator, unknown field, own paging, non-array query",
    [
      "branchCode NE",
      "branchType EQ RURAL",
      "userType NE (locked EQ)",
      "salary GT",
      "perPage 1e6",
      "queryString string",
    ],
    refusals.map((r) => (r.ok ? "FORWARDED" : `${r.status.name} ${r.message}`)),
    refusals.every((r) => !r.ok && r.status === CoreStatus.FOURZ0),
  );

  const noId = await resolveInquiryRequest(inqRequest({ queryString: [] }, " "), loader);
  const noInquiry = await resolveInquiryRequest(inqRequest({ queryString: [] }), async () => ({
    status: "FAILED",
    statusCode: CoreStatus.FOURZ13.code,
    message: "No inquiry GET.USERS",
    timestamp: "",
  }));
  recordTest(
    "5.3 No inquiry ID is FOURZ0 (invalid request, never read); an inquiry the core doesn't have is refused with FOURZ13 (record not found)",
    { noId: "recordId ' '", noInquiry: "core 413" },
    { noId, noInquiry },
    !noId.ok &&
      noId.status === CoreStatus.FOURZ0 &&
      !noInquiry.ok &&
      noInquiry.status === CoreStatus.FOURZ13,
  );

  // --- 6. BFF reply HTTP status: by the reply's outcome, whoever built it ---
  console.log("\n── 6. BFF Reply HTTP Status & Body Parsing (app/api/_lib/response) ──");
  const { httpStatusOf, parseJsonBody, sendFailed } = await import(
    "../../src/app/api/_lib/response"
  );
  const httpOf = (codes: number[]) => codes.map((statusCode) => httpStatusOf({ statusCode }));
  const denied = sendFailed(CoreStatus.FOURZ22, "Not allowed");
  const statusCases = {
    wentThrough: httpOf([200, 202, 204, 207]),
    sessionEnded: httpOf([401, 402, 403, 404, 406]),
    byRow: httpOf([400, 413, 422, 437, 500, 503]),
    notARow: httpOf([1001, 0]),
    sent: { http: denied.status, statusCode: (await denied.json()).statusCode },
  };
  recordTest(
    "6.1 httpStatusOf: 200 when the request went through (200, 202, 204, 207), 401 when the session ended (401–406), else the row's HTTP status (413 → 404, 422 → 403, 437 → 422, 503 → 503); a code that isn't a row is 400; the body keeps the core's code",
    "200 202 204 207 | 401 402 403 404 406 | 400 413 422 437 500 503 | 1001 0 | sendFailed(FOURZ22)",
    statusCases,
    JSON.stringify(statusCases.wentThrough) === JSON.stringify([200, 200, 200, 200]) &&
      JSON.stringify(statusCases.sessionEnded) === JSON.stringify([401, 401, 401, 401, 401]) &&
      JSON.stringify(statusCases.byRow) === JSON.stringify([400, 404, 403, 422, 500, 503]) &&
      JSON.stringify(statusCases.notARow) === JSON.stringify([400, 400]) &&
      statusCases.sent.http === 403 &&
      statusCases.sent.statusCode === 422,
  );

  const { z } = await import("zod");
  const bodySchema = z.object({ branchCode: z.string().min(1, "Branch code is required") });
  const postBody = (body: string) =>
    new Request("http://localhost/api/session", { method: "POST", body });
  const notJson = await parseJsonBody(postBody("{not json"), bodySchema, "bad");
  const invalid = await parseJsonBody(postBody('{"branchCode":""}'), bodySchema, "bad");
  const valid = await parseJsonBody(postBody('{"branchCode":"JB0001"}'), bodySchema, "bad");
  const invalidBody = invalid.ok ? null : await invalid.response.json();
  const bodyResult = {
    notJson: notJson.ok ? "ok" : notJson.response.status,
    invalid: invalid.ok ? "ok" : invalid.response.status,
    invalidCode: invalidBody?.statusCode,
    invalidErrors: invalidBody?.errors,
    valid: valid.ok ? valid.data.branchCode : "refused",
  };
  recordTest(
    "6.2 parseJsonBody: a body that isn't JSON or fails the schema is FOURZ0 with HTTP 400 (never a 500), one error per issue naming its field; a valid one passes",
    ["{not json", '{"branchCode":""}', '{"branchCode":"JB0001"}'],
    bodyResult,
    bodyResult.notJson === 400 &&
      bodyResult.invalid === 400 &&
      bodyResult.invalidCode === 400 &&
      JSON.stringify(bodyResult.invalidErrors) ===
        JSON.stringify([
          { code: "FOURZ0", field: "branchCode", message: "Branch code is required" },
        ]) &&
      bodyResult.valid === "JB0001",
  );

  // Consolidated Summary
  const passedTests = testCases.filter((t) => t.passed).length;
  const failedTests = testCases.filter((t) => !t.passed).length;

  console.log("\n================================================================================");
  if (failedTests === 0) {
    console.log(
      `>>> SUCCESS: ALL ${passedTests} REST TRANSPORT CAPABILITIES VALIDATED 100% CLEAN! <<<`,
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
