/**
 * Automated Verification Suite for the REST Transport & Dispatch (@/lib/infra-grpc)
 *
 * Compact, Deterministic & Transparent: Tests a single focused example of EVERY
 * capability exposed by `@/lib/infra-grpc` with explicit Input and Output visualization:
 * 1. Runtime Mode Check (isStaticMode: validates dataSource configuration)
 * 2. Service Routing & REST request (the core at CORE_URL, SERVICE_<NAME>_URL, { context, data } per
 *    function, reply normalized and flat, unknown / bad / down services, bare 401 / 403)
 * 3. Financial Transaction Classification (financial vs non-financial pipeline)
 * 4. gRPC Protocol to HTTP Status Error Translation (standard mapping matrix)
 * 5. Inquiry Branch Pinning (pinInquiryBranch: branch criteria forced to EQ the session branch)
 * 6. BFF reply status (failureHttpStatus) and JSON body parsing (parseJsonBody)
 *
 * Usage:
 *   pnpm tsx scripts/verify/verify-infra-grpc.ts
 */

import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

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
 * bare status, `CBS401` with a CBS envelope carrying 401, anything else one record with nulls.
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
      } else if (req.url === "/finx/transaction" && control === "CBS401") {
        json(401, cbsReply(null, { status: "FAIL", statusCode: 401, message: "Token expired" }));
      } else if (req.url === "/finx/transaction") {
        json(
          200,
          cbsReply({
            recordId: "C1",
            record: { name: "ALI" },
            auditData: { recStatus: "AU", recCurrNumber: 2, authBy: null },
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
  process.env.CORE_URL = `${rest.base}/finx/`;
  process.env.SERVICE_FINXURM_URL = `${rest.base}/finxurm`;
  process.env.SERVICE_FINXLOAN_URL = "localhost:8383";
  process.env.SERVICE_FINXBAD_URL = `${rest.base}/bad`;
  process.env.SERVICE_FINXDOWN_URL = "http://127.0.0.1:1/finxdown";

  const { resolveService, serverConfig } = await import("@/lib/core-config/server");
  const { dispatch, grpcStatusToHttp, isStaticMode } = await import("@/lib/infra-grpc");

  console.log("\n================================================================================");
  console.log("             CBS REST TRANSPORT & DISPATCH VERIFICATION                         ");
  console.log("================================================================================");
  console.log(" Architecture : Server-Side REST Transport & Dispatch (@/lib/infra-grpc)");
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
  const core = resolveService("");
  recordTest(
    "2.1 Empty or default servicePath routes to the core over REST at CORE_URL (trailing slash stripped)",
    { servicePath: "", CORE_URL: process.env.CORE_URL },
    core,
    core?.name === "default" &&
      core.protocol === "rest" &&
      core.address === `${rest.base}/finx` &&
      resolveService(" Default ")?.name === "default",
  );

  const urm = resolveService("FinXURM");
  const loan = resolveService("finxloan");
  recordTest(
    "2.2 SERVICE_<NAME>_URL registers NAME (any case); the address picks the protocol",
    { FinXURM: process.env.SERVICE_FINXURM_URL, finxloan: process.env.SERVICE_FINXLOAN_URL },
    { urm, loan },
    urm?.name === "finxurm" && urm.protocol === "rest" && loan?.protocol === "grpc",
  );

  const baseEnvelope = {
    servicePath: "",
    controlName: "CUSTOMER",
    recordId: "C1",
    branchCode: "JB9999",
    authLevel: 1,
    userId: "U1",
    channel: "web-client",
    clientIp: "10.0.0.7",
    dateTime: "2026-12-10T10:00:00+06:00",
    data: {},
  };
  const unknown = await dispatch(
    { ...baseEnvelope, servicePath: "finxnone", requestType: "GET", recordFunction: "S" },
    "tok",
  );
  recordTest(
    "2.3 An unregistered service fails with 503 and is never sent to the core",
    { servicePath: "finxnone" },
    { status: unknown.status, statusCode: unknown.statusCode, message: unknown.message },
    resolveService("finxnone") === undefined &&
      unknown.status === "FAIL" &&
      unknown.statusCode === 503 &&
      rest.received.length === 0,
  );

  // One request per data shape (Phase 4.2): what the core receives at CORE_URL + /transaction
  const queryData = { listMode: "R", idQuery: "", perPage: 1000, curPage: 1 };
  const search = { inqType: "DFT", perPage: 30, curPage: 1, queryData: [] };
  const draft = { name: "ALI", auditData: { recCurrNumber: 3, inputBy: "U9" } };
  const shapes: Array<{
    label: string;
    requestType: string;
    recordFunction: string;
    recordId?: string;
    data?: Record<string, unknown>;
    expected: unknown;
    write: boolean;
  }> = [
    {
      label: "GET S",
      requestType: "GET",
      recordFunction: "S",
      expected: { recordId: "C1" },
      write: false,
    },
    {
      label: "GET I",
      requestType: "GET",
      recordFunction: "I",
      expected: { recordId: "C1" },
      write: false,
    },
    {
      label: "GET L",
      requestType: "GET",
      recordFunction: "L",
      data: { queryData, extra: 1 },
      expected: { queryData },
      write: false,
    },
    {
      label: "GET ID",
      requestType: "GET",
      recordFunction: "ID",
      recordId: "",
      expected: { recordId: "" },
      write: false,
    },
    {
      label: "GET Q",
      requestType: "GET",
      recordFunction: "Q",
      recordId: "",
      data: search,
      expected: search,
      write: false,
    },
    {
      label: "PUT N",
      requestType: "PUT",
      recordFunction: "N",
      data: { name: "ALI" },
      expected: { recordId: "C1", record: { name: "ALI" }, auditData: {} },
      write: true,
    },
    {
      label: "PUT U",
      requestType: "PUT",
      recordFunction: "U",
      data: draft,
      expected: { recordId: "C1", record: { name: "ALI" }, auditData: draft.auditData },
      write: true,
    },
    {
      label: "PUT H",
      requestType: "PUT",
      recordFunction: "H",
      data: draft,
      expected: { recordId: "C1", record: { name: "ALI" }, auditData: draft.auditData },
      write: true,
    },
    {
      label: "PUT A",
      requestType: "PUT",
      recordFunction: "A",
      expected: { recordId: "C1" },
      write: true,
    },
    {
      label: "DEL D",
      requestType: "DEL",
      recordFunction: "D",
      expected: { recordId: "C1" },
      write: true,
    },
    {
      label: "REV R",
      requestType: "REV",
      recordFunction: "R",
      expected: { recordId: "C1" },
      write: true,
    },
  ];
  const sentBodies: Record<string, unknown> = {};
  const shapeChecks: Record<string, boolean> = {};
  for (const shape of shapes) {
    const idempotencyKey = randomUUID();
    rest.received.length = 0;
    await dispatch(
      {
        ...baseEnvelope,
        requestType: shape.requestType,
        recordFunction: shape.recordFunction,
        recordId: shape.recordId ?? baseEnvelope.recordId,
        data: shape.data ?? {},
        // Sent on every request here: only a write may forward it
        idempotencyKey,
      },
      "tok",
    );
    const got = rest.received[0];
    const context = (got?.body.context ?? {}) as Record<string, unknown>;
    sentBodies[shape.label] = got?.body.data;
    shapeChecks[shape.label] =
      got?.url === "/finx/transaction" &&
      got.auth === "Bearer tok" &&
      JSON.stringify(Object.keys(got.body).sort()) === JSON.stringify(["context", "data"]) &&
      JSON.stringify(got.body.data) === JSON.stringify(shape.expected) &&
      context.controlName === "CUSTOMER" &&
      context.servicePath === "default" &&
      context.requestType === shape.requestType &&
      context.recordFunction === shape.recordFunction &&
      context.userId === "U1" &&
      context.branchCode === "JB9999" &&
      context.authLevel === 1 &&
      context.channel === "web-client" &&
      context.dateTime === baseEnvelope.dateTime &&
      context.ip === "10.0.0.7" &&
      (shape.write ? context.idempotencyKey === idempotencyKey : !("idempotencyKey" in context));
  }
  recordTest(
    "2.4 The core gets { context, data } at CORE_URL + /transaction with the Bearer token: the same context on every request (idempotencyKey only on PUT / DEL / REV) and data by function (saves and holds send record + auditData)",
    shapes.map((shape) => shape.label),
    { sentBodies, failed: Object.keys(shapeChecks).filter((label) => !shapeChecks[label]) },
    Object.values(shapeChecks).every(Boolean),
  );

  const read = await dispatch({ ...baseEnvelope, requestType: "GET", recordFunction: "S" }, "tok");
  recordTest(
    '2.5 The reply is normalized: null idempotencyKey / message become "", null errors [], data flat with null audit fields dropped',
    "core: { recordId, record: { name }, auditData: { recStatus, recCurrNumber, authBy: null } }, nulls",
    read,
    read.status === "SUCCESS" &&
      read.statusCode === 200 &&
      read.idempotencyKey === "" &&
      read.message === "" &&
      Array.isArray(read.errors) &&
      read.errors.length === 0 &&
      JSON.stringify(read.data) ===
        JSON.stringify({
          recordId: "C1",
          name: "ALI",
          auditData: { recStatus: "AU", recCurrNumber: 2 },
        }),
  );

  rest.received.length = 0;
  const viaService = await dispatch(
    {
      ...baseEnvelope,
      servicePath: " FinXURM ",
      requestType: "GET",
      recordFunction: "L",
      data: { queryData },
    },
    "tok",
  );
  const toService = rest.received[0];
  recordTest(
    "2.6 A microservice gets the same request at its base URL + /transaction, servicePath as configured, Bearer token; its list comes back flat",
    { servicePath: " FinXURM ", SERVICE_FINXURM_URL: process.env.SERVICE_FINXURM_URL },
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
        JSON.stringify({ records: [{ recordId: "UM1", fullName: "RAHIM" }] }),
  );

  const failureOf = async (servicePath: string, controlName = "CUSTOMER") => {
    const reply = await dispatch(
      { ...baseEnvelope, servicePath, controlName, requestType: "GET", recordFunction: "S" },
      "tok",
    );
    return [reply.status, reply.statusCode] as const;
  };
  const failures = {
    bad: await failureOf("finxbad"),
    down: await failureOf("finxdown"),
    bare401: await failureOf("", "BARE401"),
    bare403: await failureOf("", "BARE403"),
    cbs401: await failureOf("", "CBS401"),
  };
  rest.close();
  recordTest(
    "2.7 Failures: a non-CBS reply is 502, an unreachable service 503; a bare 401 / 403 keeps its status, and so does a CBS reply carrying 401 (the proxy then ends the session)",
    {
      finxbad: "HTTP 500 text",
      finxdown: "nothing listening",
      core: "bare 401, bare 403, CBS 401",
    },
    failures,
    failures.bad.join() === "FAIL,502" &&
      failures.down.join() === "FAIL,503" &&
      failures.bare401.join() === "FAIL,401" &&
      failures.bare403.join() === "FAIL,403" &&
      failures.cbs401.join() === "FAIL,401",
  );

  // ── 3. Financial Transaction Classification ──
  console.log("\n── 3. Financial Transaction Classification ──");
  const financialTypes = serverConfig.grpc.financialTransactionTypes;
  const requiredFinancialTypes = ["ATT", "CTT", "AFT"];
  recordTest(
    "3.1 Validates financial transaction types configured for dual-phase processing",
    { configuredTypes: financialTypes, required: requiredFinancialTypes },
    { isConfigured: financialTypes.length > 0, typesCount: financialTypes.length },
    requiredFinancialTypes.every((t) => financialTypes.includes(t)),
  );

  // ── 4. gRPC Protocol to HTTP Status Translation ──
  console.log("\n── 4. gRPC Protocol to HTTP Status Translation (grpcStatusToHttp) ──");
  const mappingExamples: Array<{ grpcCode: number; expectedHttp: number; name: string }> = [
    { grpcCode: 0, expectedHttp: 200, name: "OK" },
    { grpcCode: 3, expectedHttp: 400, name: "INVALID_ARGUMENT" },
    { grpcCode: 5, expectedHttp: 404, name: "NOT_FOUND" },
    { grpcCode: 7, expectedHttp: 403, name: "PERMISSION_DENIED" },
    { grpcCode: 16, expectedHttp: 401, name: "UNAUTHENTICATED" },
    { grpcCode: 14, expectedHttp: 503, name: "UNAVAILABLE" },
  ];

  for (const item of mappingExamples) {
    const res = grpcStatusToHttp({ code: item.grpcCode, details: `Simulated ${item.name}` });
    recordTest(
      `4.${item.grpcCode} Translates gRPC ${item.name} (${item.grpcCode}) to HTTP ${item.expectedHttp}`,
      { grpcCode: item.grpcCode, name: item.name },
      { httpStatus: res.status, message: res.message },
      res.status === item.expectedHttp,
    );
  }

  // ── 5. Inquiry Resolution (resolveInquiryEnvelope: the GET + Q search sent to the core) ──
  console.log("\n── 5. Inquiry Resolution (resolveInquiryEnvelope) ──");
  const { resolveInquiryEnvelope } = await import("../../src/app/api/_lib/inquiry");
  const { inquiryPageSize } = await import("@/lib/cbs-inquiry-spec");
  const definition = {
    INQInfo: {
      controllerName: "users",
      description: "Branch users",
      showBranchWise: true,
      fixedSelection: 'recStatus EQ "AU"',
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
  const loaded: Array<Record<string, unknown>> = [];
  const loader = async (target: Record<string, unknown>) => {
    loaded.push(target);
    return { status: "SUCCESS" as const, statusCode: 200, data: definition, timestamp: "" };
  };
  const inqRequest = (data: Record<string, unknown>, recordId = "get.users") => ({
    servicePath: "default",
    requestType: "GET",
    controlName: "ACCOUNT",
    branchCode: "JB0001",
    recordFunction: "Q",
    recordId,
    authLevel: 1,
    userId: "U1",
    channel: "web-client",
    data,
  });

  const resolved = await resolveInquiryEnvelope(
    inqRequest({
      queryString: [
        { selectFieldName: "fullName", selectFieldOperator: "CT", selectFieldValue: " ali " },
      ],
    }),
    loader,
  );
  const sentQuery = resolved.ok
    ? (resolved.envelope.data.queryData as Array<Record<string, string>>)
    : [];
  recordTest(
    "5.1 The search comes from the saved inquiry: GET + Q on the controller, its service and inqType, branch pin, fixed selection, operator filter (operators lowercase), page size",
    { browser: "recordId get.users, controlName ACCOUNT (ignored), fullName CT ' ali '" },
    resolved,
    resolved.ok &&
      loaded[0]?.requestType === "GET" &&
      loaded[0]?.controlName === "INQUIRY" &&
      loaded[0]?.recordId === "GET.USERS" &&
      loaded[0]?.servicePath === "default" &&
      resolved.envelope.requestType === "GET" &&
      resolved.envelope.recordFunction === "Q" &&
      resolved.envelope.controlName === "USERS" &&
      resolved.envelope.data.inqType === "DFT" &&
      resolved.envelope.servicePath === "finxurm" &&
      resolved.envelope.recordId === "" &&
      // The fixture sets no paging, so one unpaged page applies
      resolved.envelope.data.perPage ===
        inquiryPageSize({ perpageItem: "", showPagination: false }) &&
      resolved.envelope.data.curPage === 1 &&
      sentQuery.map((c) => `${c.queryField} ${c.queryOperator} ${c.queryValue}`).join("; ") ===
        "branchCode eq JB0001; recStatus eq AU; fullName ct ali",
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
          { selectFieldName: "recStatus", selectFieldOperator: "EQ", selectFieldValue: "INAU" },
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
    ].map((data) => resolveInquiryEnvelope(inqRequest(data), loader)),
  );
  recordTest(
    "5.2 Tampering is refused with 400, never forwarded: branch filter, fixed field, locked operator, unknown field, own paging, non-array query",
    [
      "branchCode NE",
      "recStatus EQ INAU",
      "userType NE (locked EQ)",
      "salary GT",
      "perPage 1e6",
      "queryString string",
    ],
    refusals.map((r) => (r.ok ? "FORWARDED" : `${r.status} ${r.message}`)),
    refusals.every((r) => !r.ok && r.status === 400),
  );

  const noId = await resolveInquiryEnvelope(inqRequest({ queryString: [] }, " "), loader);
  const missing = await resolveInquiryEnvelope(inqRequest({ queryString: [] }), async () => ({
    status: "RECORD_NOT_FOUND" as const,
    statusCode: 404,
    message: "No inquiry GET.USERS",
    timestamp: "",
  }));
  recordTest(
    "5.3 No inquiry ID is a 400; an inquiry the core doesn't have is refused with the core's status",
    { noId: "recordId ' '", missing: "RECORD_NOT_FOUND 404" },
    { noId, missing },
    !noId.ok && noId.status === 400 && !missing.ok && missing.status === 404,
  );

  // --- 6. BFF reply status: the core's code becomes a valid HTTP failure status ---
  console.log("\n── 6. BFF Reply Status & Body Parsing (app/api/_lib/response) ──");
  const { failureHttpStatus, parseJsonBody, apiFail } = await import(
    "../../src/app/api/_lib/response"
  );
  const statusCases = {
    kept404: failureHttpStatus(404, "FAIL"),
    kept503: failureHttpStatus(503, "ERROR"),
    business1001: failureHttpStatus(1001, "FAIL"),
    zeroError: failureHttpStatus(0, "ERROR"),
    failAs200: failureHttpStatus(200, "FAIL"),
    missing: failureHttpStatus(undefined),
    apiFail1001: apiFail("Insufficient balance", 1001).status,
  };
  recordTest(
    "6.1 failureHttpStatus: keeps 400–599, turns 0 / 200 / business codes into 400 (FAIL) or 502 (ERROR), and apiFail never throws",
    "404 FAIL, 503 ERROR, 1001 FAIL, 0 ERROR, 200 FAIL, undefined, apiFail(…, 1001)",
    statusCases,
    statusCases.kept404 === 404 &&
      statusCases.kept503 === 503 &&
      statusCases.business1001 === 400 &&
      statusCases.zeroError === 502 &&
      statusCases.failAs200 === 400 &&
      statusCases.missing === 400 &&
      statusCases.apiFail1001 === 400,
  );

  const { z } = await import("zod");
  const bodySchema = z.object({ branchCode: z.string().min(1, "Branch code is required") });
  const postBody = (body: string) =>
    new Request("http://localhost/api/session", { method: "POST", body });
  const notJson = await parseJsonBody(postBody("{not json"), bodySchema, "bad");
  const invalid = await parseJsonBody(postBody('{"branchCode":""}'), bodySchema, "bad");
  const valid = await parseJsonBody(postBody('{"branchCode":"JB0001"}'), bodySchema, "bad");
  const bodyResult = {
    notJson: notJson.ok ? "ok" : notJson.response.status,
    invalid: invalid.ok ? "ok" : invalid.response.status,
    valid: valid.ok ? valid.data.branchCode : "refused",
  };
  recordTest(
    "6.2 parseJsonBody: a body that isn't JSON or fails the schema is a 400 (never a 500); a valid one passes",
    ["{not json", '{"branchCode":""}', '{"branchCode":"JB0001"}'],
    bodyResult,
    bodyResult.notJson === 400 && bodyResult.invalid === 400 && bodyResult.valid === "JB0001",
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
