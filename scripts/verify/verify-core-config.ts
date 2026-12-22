/**
 * Automated Verification Suite for CBS Core Configuration (@/lib/core-config)
 *
 * Compact, Deterministic & Transparent: Tests a single focused example of EVERY
 * capability exposed by `@/lib/core-config` with explicit Input and Output visualization:
 * 1. Runtime Environment Permutations (offline static, live REST at CORE_URL, retired grpc rejected)
 * 2. Microservice Registry (serviceEnvSchema: SERVICE_<NAME>_URL, wire servicePath names)
 * 3. Client Storage & Cookie Keys Invariants (clientConfig)
 *
 * Usage:
 *   pnpm tsx scripts/verify/verify-core-config.ts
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
  const { clientConfig } = await import("@/lib/core-config");
  const { cbsWirePayloadSchema, envSchema, publicEnvSchema, serviceEnvSchema } = await import(
    "@/lib/data-schemas"
  );

  console.log("================================================================================");
  console.log("       CBS CORE CONFIGURATION VERIFICATION (@/lib/core-config)                  ");
  console.log("================================================================================");

  // 1. Offline Permutation Validation
  const envOfflineRaw = {
    DATA_SOURCE: "static",
    CACHE_ENABLED: "false",
    NODE_ENV: "development",
  };
  const envOffline = envSchema.safeParse(envOfflineRaw);
  recordTest(
    "1. Offline Permutation: Parses static data source without external network services",
    envOfflineRaw,
    { success: envOffline.success, dataSource: envOffline.data?.DATA_SOURCE },
    envOffline.success === true && envOffline.data?.DATA_SOURCE === "static",
  );

  // 2. The retired gRPC data source fails start-up
  const envGrpcRaw = { DATA_SOURCE: "grpc", CACHE_ENABLED: "false", NODE_ENV: "production" };
  const envGrpc = envSchema.safeParse(envGrpcRaw);
  recordTest(
    "2. Retired Permutation: DATA_SOURCE=grpc is rejected (only rest or static)",
    envGrpcRaw,
    { success: envGrpc.success },
    envGrpc.success === false,
  );

  // 2b. Live REST core: DATA_SOURCE=rest needs an http(s) CORE_URL, kept without trailing slashes
  const restEnv = (CORE_URL?: string) =>
    envSchema.safeParse({ DATA_SOURCE: "rest", CACHE_ENABLED: "false", CORE_URL });
  const restOk = restEnv(" http://172.18.18.66:8080/finx// ");
  const restCases = {
    url: restOk.data?.CORE_URL,
    lookupPageSize: publicEnvSchema.parse({}).NEXT_PUBLIC_LOOKUP_PAGE_SIZE,
    missing: restEnv(undefined).success,
    noScheme: restEnv("172.18.18.66:8080/finx").success,
    otherScheme: restEnv("ftp://172.18.18.66/finx").success,
    bareScheme: restEnv("http://").success,
  };
  recordTest(
    "2b. REST Permutation: CORE_URL must be an http(s) base URL (trailing slashes stripped); NEXT_PUBLIC_LOOKUP_PAGE_SIZE defaults to 1000",
    ["http://172.18.18.66:8080/finx//", "(none)", "no scheme", "ftp://", "http://"],
    restCases,
    restOk.success &&
      restCases.url === "http://172.18.18.66:8080/finx" &&
      restCases.lookupPageSize === 1000 &&
      !restCases.missing &&
      !restCases.noScheme &&
      !restCases.otherScheme &&
      !restCases.bareScheme,
  );

  // 3. Microservice Registry (SERVICE_<NAME>_URL)
  const registry = serviceEnvSchema.safeParse({
    CORE_URL: "http://172.18.18.66:8080/finx",
    SERVICE_FINXURM_URL: " http://localhost:8282/finxurm/inq ",
    SERVICE_FINXLOAN_URL: "https://loan.local/finxloan/",
  });
  recordTest(
    "3.1 Service Registry: collects SERVICE_<NAME>_URL as lowercase names, ignores other keys",
    {
      SERVICE_FINXURM_URL: "http://localhost:8282/finxurm/inq",
      SERVICE_FINXLOAN_URL: "https://loan.local/finxloan",
    },
    registry.data,
    JSON.stringify(registry.data) ===
      JSON.stringify({
        finxurm: "http://localhost:8282/finxurm/inq",
        finxloan: "https://loan.local/finxloan",
      }),
  );

  const rejected = [
    { SERVICE_URM_BASE_URL: "http://localhost:8282" },
    { SERVICE_FINXURM_ULR: "localhost:8282" },
    { SERVICE_DEFAULT_URL: "localhost:9090" },
    { SERVICE_FINXURM_URL: "localhost" },
    { SERVICE_FINXLOAN_URL: "localhost:8383" },
    { SERVICE_FINXURM_URL: "http://" },
  ].map((vars) => ({ vars, ok: serviceEnvSchema.safeParse(vars).success }));
  recordTest(
    "3.2 Service Registry: start-up fails on a retired or misspelled key, the reserved default, a non-http(s) address",
    rejected.map((r) => r.vars),
    rejected,
    rejected.every((r) => !r.ok),
  );

  const wire = (servicePath: string) =>
    cbsWirePayloadSchema.safeParse({
      context: { controlName: "ACCOUNT", servicePath, requestType: "GET", recordFunction: "S" },
      data: { recordId: "AC1001" },
    }).success;
  recordTest(
    "3.3 Wire servicePath: a service name only (missing means the core); never empty or an address",
    ["finxurm", "", "/api/v1/data", "localhost:8282"],
    {
      finxurm: wire("finxurm"),
      empty: wire(""),
      path: wire("/api/v1/data"),
      host: wire("localhost:8282"),
    },
    wire("finxurm") && !wire("") && !wire("/api/v1/data") && !wire("localhost:8282"),
  );

  // 4. Client Storage Namespace Invariants
  const sampleTab = "TAB_101";
  const draftKey = clientConfig.storage.session.draft(sampleTab);
  const criteriaKey = clientConfig.storage.session.criteria(sampleTab);
  recordTest(
    "4. Client Config: Storage key namespaces for drafts and criteria",
    { tabId: sampleTab },
    { draftKey, criteriaKey },
    draftKey.includes("cbs:draft:TAB_101") && criteriaKey.includes("cbs:criteria:TAB_101"),
  );

  // Final Summary
  console.log("\n================================================================================");
  const passedTests = testCases.filter((t) => t.passed).length;
  const failedTests = testCases.filter((t) => !t.passed).length;

  if (failedTests === 0) {
    console.log(
      `\x1b[32m✔ SUCCESS: ALL ${passedTests} CORE CONFIGURATION CAPABILITIES VALIDATED 100% CLEAN!\x1b[0m`,
    );
    console.log(
      "================================================================================\n",
    );
  } else {
    console.error(`\x1b[31m✖ FAILURE: ${failedTests} TESTS FAILED!\x1b[0m`);
    console.log(
      "================================================================================\n",
    );
    process.exit(1);
  }
}

runSuite().catch((err: unknown) => {
  console.error("Fatal Test Suite Crash:", err);
  process.exit(1);
});
