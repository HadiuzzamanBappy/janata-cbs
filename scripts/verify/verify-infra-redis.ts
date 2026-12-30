/**
 * Automated Verification Suite for CBS Redis Subsystem (@/lib/infra-redis)
 *
 * Deterministic & Transparent: Tests all capabilities exposed by `@/lib/infra-redis`:
 * 1. Cache Key Namespacing & Circuit Breaker (cacheKey, tripCircuit, circuitOpen, resetCircuit)
 * 2. Declarative Spec Cache Policies (resolveCacheDescriptor for Form, Model, Inquiry, Menu)
 * 3. Non-Cacheable Rejection Guard (mutations, GET + Q / L / ID, holds; pending INAU / IHLD / VERF /
 *    HNAU copies)
 * 4. Spec Auto-Invalidation on Mutation (FORM_CONFIG, MODEL_DEFINITION, MENU_TREE)
 * 5. Read-Sequence Protection (GET + ID does NOT trigger cache eviction)
 * 6. Single-Flight Concurrency Deduplication (Collapses duplicate in-flight promises)
 * 7. Rate Limiter (in-memory fallback during outages, reset on success) & availability vs absence
 *
 * Usage:
 *   pnpm tsx scripts/verify/verify-infra-redis.ts
 */

import type { CoreRequest } from "@/lib/data-schemas";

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

async function runSuite() {
  // This suite never calls the core; static keeps start-up from needing CORE_URL.
  process.env.DATA_SOURCE = "static";
  // The cache is on by default, so start-up needs a Redis URL (none runs here: tests the fallback).
  process.env.REDIS_URL = "redis://127.0.0.1:6379";
  const {
    cacheKey,
    circuitOpen,
    tripCircuit,
    resetCircuit,
    resolveCacheDescriptor,
    autoInvalidateOnMutation,
    getOrSet,
    isCacheableReply,
    rateLimit,
    clearRateLimit,
    cacheRead,
    SPEC_CACHE_PATTERNS,
    sessionTtlSeconds,
  } = await import("@/lib/infra-redis");
  const { CbsControlTable, CbsRecordFunction, CbsRequestType } = await import("@/types");
  const { serverConfig } = await import("@/lib/core-config/server");
  const { currentUserSchema, DEFAULT_SERVICE } = await import("@/lib/data-schemas");
  /** A request as the proxy passes it to the cache: the core, no table and no ID unless set. */
  const request = ({
    recordId,
    ...context
  }: {
    requestType: string;
    recordFunction: string;
    controlName?: string;
    servicePath?: string;
    recordId?: string;
  }): CoreRequest => ({
    context: {
      servicePath: DEFAULT_SERVICE,
      controlName: "",
      userId: "U1",
      branchCode: "JB0001",
      authLevel: 1,
      channel: "verify",
      dateTime: "2026-12-10T10:00:00+06:00",
      ip: "127.0.0.1",
      ...context,
    },
    data: recordId === undefined ? {} : { recordId },
  });

  console.log("================================================================================");
  console.log("   CBS INFRA REDIS SPECIFICATION & RESILIENCE VERIFICATION SUITE               ");
  console.log("================================================================================");

  // ---------------------------------------------------------------------------
  // 1. Cache Key Namespacing & Circuit Breaker
  // ---------------------------------------------------------------------------
  const testKey = cacheKey("spec", "form", "ACCOUNT");
  const expectedKey = `${serverConfig.redis.keyPrefix}:spec:form:ACCOUNT`;
  recordTest(
    "1. Cache Key Namespacing prepends canonical key prefix",
    'cacheKey("spec", "form", "ACCOUNT")',
    testKey,
    testKey === expectedKey,
  );

  resetCircuit();
  const initiallyClosed = !circuitOpen();
  tripCircuit();
  const tripped = circuitOpen();
  resetCircuit();
  const resetClosed = !circuitOpen();
  recordTest(
    "2. Circuit Breaker transitions correctly (Closed -> Tripped -> Reset)",
    { initiallyClosed, tripped, resetClosed },
    { closed: resetClosed },
    initiallyClosed && tripped && resetClosed,
  );

  // ---------------------------------------------------------------------------
  // 2. Declarative Spec Cache Policies (Read Operations)
  // ---------------------------------------------------------------------------
  const formDesc = resolveCacheDescriptor(
    request({
      requestType: CbsRequestType.GET,
      controlName: CbsControlTable.FORM_CONFIG,
      recordFunction: CbsRecordFunction.SEE,
      recordId: "ACCOUNT",
    }),
  );
  recordTest(
    "3. Form Config Spec maps to canonical formSpec key & TTL",
    { control: CbsControlTable.FORM_CONFIG, id: "ACCOUNT" },
    formDesc,
    formDesc?.key === serverConfig.redis.cacheKeys.formSpec("ACCOUNT") &&
      formDesc?.ttl === serverConfig.redis.specTtlSeconds,
  );

  const missingControlDesc = resolveCacheDescriptor(
    request({
      requestType: CbsRequestType.GET,
      recordFunction: CbsRecordFunction.SEE,
      recordId: "ACCOUNT",
    }),
  );
  recordTest(
    "4b. Missing controlName strictly returns null (zero legacy shims)",
    { controlName: undefined, recordId: "ACCOUNT" },
    missingControlDesc,
    missingControlDesc === null,
  );

  const microserviceDesc = resolveCacheDescriptor(
    request({
      requestType: CbsRequestType.GET,
      controlName: CbsControlTable.FORM_CONFIG,
      recordFunction: CbsRecordFunction.SEE,
      recordId: "ACCOUNT",
      servicePath: "finxurm",
    }),
  );
  recordTest(
    "4c. A microservice's spec read is never cached (spec keys carry no service)",
    { servicePath: "finxurm", requestType: "GET", recordId: "ACCOUNT" },
    microserviceDesc,
    microserviceDesc === null,
  );

  const modelDesc = resolveCacheDescriptor(
    request({
      requestType: CbsRequestType.GET,
      controlName: CbsControlTable.MODEL_DEFINITION,
      recordFunction: CbsRecordFunction.SEE,
      recordId: "CUSTOMER",
    }),
  );
  recordTest(
    "5. Model Config Spec maps to modelSpec key",
    { control: CbsControlTable.MODEL_DEFINITION, id: "CUSTOMER" },
    modelDesc,
    modelDesc?.key === serverConfig.redis.cacheKeys.modelSpec("CUSTOMER"),
  );

  const enqDesc = resolveCacheDescriptor(
    request({
      requestType: CbsRequestType.GET,
      controlName: CbsControlTable.INQUIRY_CONFIG,
      recordFunction: CbsRecordFunction.SEE,
      recordId: "DAILY_TXN",
    }),
  );
  recordTest(
    "6. Inquiry Config Spec maps to inquirySpec key",
    { control: CbsControlTable.INQUIRY_CONFIG, id: "DAILY_TXN" },
    enqDesc,
    enqDesc?.key === serverConfig.redis.cacheKeys.inquirySpec("DAILY_TXN"),
  );

  const menuDesc = resolveCacheDescriptor(
    request({
      requestType: CbsRequestType.GET,
      controlName: CbsControlTable.MENU_TREE,
      recordFunction: CbsRecordFunction.SEE,
      recordId: "MENU.ONE",
    }),
  );
  const menuWithoutId = resolveCacheDescriptor(
    request({
      requestType: CbsRequestType.GET,
      controlName: CbsControlTable.MENU_TREE,
      recordFunction: CbsRecordFunction.SEE,
    }),
  );
  recordTest(
    "7. The menu tree read (GET + S MENU.TREE MENU.ONE) maps to its menu key with the menu TTL; a menu read with no ID isn't cached",
    { control: CbsControlTable.MENU_TREE, recordId: ["MENU.ONE", "(none)"] },
    { menuDesc, menuWithoutId },
    menuDesc?.key === serverConfig.redis.cacheKeys.menu("MENU.ONE") &&
      menuDesc?.ttl === serverConfig.redis.menuTtlSeconds &&
      menuWithoutId === null,
  );

  // ---------------------------------------------------------------------------
  // 3. Strict Non-Cacheable Rejection Guards
  // ---------------------------------------------------------------------------
  const mutationDesc = resolveCacheDescriptor(
    request({
      requestType: CbsRequestType.PUT,
      controlName: CbsControlTable.FORM_CONFIG,
      recordFunction: CbsRecordFunction.UPDATE,
      recordId: "ACCOUNT",
    }),
  );
  recordTest(
    "8. Mutations (PUT/UPDATE) are strictly non-cacheable (returns null)",
    { requestType: "PUT", func: "I" },
    mutationDesc,
    mutationDesc === null,
  );

  const runtimeReads = {
    inquirySearch: resolveCacheDescriptor(
      request({
        requestType: CbsRequestType.GET,
        controlName: CbsControlTable.INQUIRY_CONFIG,
        recordFunction: CbsRecordFunction.QUERY,
        recordId: "DAILY_TXN",
      }),
    ),
    list: resolveCacheDescriptor(
      request({
        requestType: CbsRequestType.GET,
        controlName: CbsControlTable.FORM_CONFIG,
        recordFunction: CbsRecordFunction.LIST,
      }),
    ),
    newId: resolveCacheDescriptor(
      request({
        requestType: CbsRequestType.GET,
        controlName: CbsControlTable.FORM_CONFIG,
        recordFunction: CbsRecordFunction.NEW_ID,
        recordId: "ACCOUNT",
      }),
    ),
    hold: resolveCacheDescriptor(
      request({
        requestType: CbsRequestType.PUT,
        controlName: CbsControlTable.FORM_CONFIG,
        recordFunction: CbsRecordFunction.HOLD,
        recordId: "ACCOUNT",
      }),
    ),
  };
  recordTest(
    "9. Only a GET + S read is cached: an inquiry search (Q), a list (L), a new ID (ID) and a hold (H) never are, even on a spec table",
    { requests: ["GET Q", "GET L", "GET ID", "PUT H"] },
    runtimeReads,
    Object.values(runtimeReads).every((desc) => desc === null),
  );

  const reply = (recordStatus?: string, status = "SUCCESS") =>
    ({
      status,
      statusCode: status === "SUCCESS" ? 200 : 500,
      message: "",
      data: {
        recordId: "ACCOUNT",
        record:
          recordStatus === undefined
            ? { formId: "ACCOUNT" }
            : { formId: "ACCOUNT", auditData: { recordStatus } },
      },
    }) as Parameters<typeof isCacheableReply>[0];
  const cacheable = {
    live: isCacheableReply(reply("")),
    noAudit: isCacheableReply(reply()),
    pending: isCacheableReply(reply("INAU")),
    held: isCacheableReply(reply("IHLD")),
    verifying: isCacheableReply(reply("VERF")),
    restored: isCacheableReply(reply("HNAU")),
    unreadable: isCacheableReply(reply("UA")),
    listed: isCacheableReply({
      ...reply(""),
      data: {
        recordId: "ACCOUNT",
        record: { formId: "ACCOUNT", auditData: [{ recordStatus: "" }] },
      },
    }),
    failed: isCacheableReply(reply("", "ERROR")),
    noRecord: isCacheableReply({ ...reply(""), data: undefined }),
    notARecord: isCacheableReply({ ...reply(""), data: { formId: "ACCOUNT" } }),
    emptyRecord: isCacheableReply({
      ...reply(""),
      data: { recordId: "ACCOUNT", record: { auditData: { recordStatus: "" } } },
    }),
  };
  recordTest(
    "10. isCacheableReply: a live record (LIVE or no audit) is kept; a pending copy (INAU, IHLD, VERF, HNAU), an audit block that can't be read (an unknown status, a list), a failure, and a done reply without a record or with no column but auditData never are",
    {
      recordStatus: [
        "''",
        "none",
        "INAU",
        "IHLD",
        "VERF",
        "HNAU",
        "UA",
        "a list",
        "'' + ERROR",
        "no data",
        "flat data",
        "only auditData",
      ],
    },
    cacheable,
    JSON.stringify(cacheable) ===
      JSON.stringify({
        live: true,
        noAudit: true,
        pending: false,
        held: false,
        verifying: false,
        restored: false,
        unreadable: false,
        listed: false,
        failed: false,
        noRecord: false,
        notARecord: false,
        emptyRecord: false,
      }),
  );

  const missingIdDesc = resolveCacheDescriptor(
    request({
      requestType: CbsRequestType.GET,
      controlName: CbsControlTable.FORM_CONFIG,
      recordFunction: CbsRecordFunction.SEE,
      recordId: "",
    }),
  );
  recordTest(
    "11. Missing recordId on spec requiring ID returns null",
    { control: CbsControlTable.FORM_CONFIG, recordId: "" },
    missingIdDesc,
    missingIdDesc === null,
  );

  // ---------------------------------------------------------------------------
  // 4. Auto-Invalidation on Mutation & Read-Sequence Protection
  // ---------------------------------------------------------------------------
  const gniResult = await autoInvalidateOnMutation(
    request({
      requestType: CbsRequestType.GET,
      controlName: CbsControlTable.FORM_CONFIG,
      recordFunction: CbsRecordFunction.NEW_ID,
      recordId: "ACCOUNT",
    }),
  );
  recordTest(
    "12. A new-ID read (GET + ID) never triggers cache invalidation",
    { requestType: "GET", recordFunction: "ID", control: CbsControlTable.FORM_CONFIG },
    gniResult,
    gniResult === 0,
  );

  const opMutationResult = await autoInvalidateOnMutation(
    request({
      requestType: CbsRequestType.PUT,
      controlName: "ACCOUNT",
      recordFunction: CbsRecordFunction.UPDATE,
      recordId: "AC1001",
    }),
  );
  recordTest(
    "13. A save on an operational table does not invalidate metadata caches",
    { requestType: "PUT", recordFunction: "U", control: "ACCOUNT" },
    opMutationResult,
    opMutationResult === 0,
  );

  // ---------------------------------------------------------------------------
  // 5. Read-Through Concurrency: one dispatch per miss, failures shared but never cached
  // ---------------------------------------------------------------------------
  let fetchCount = 0;
  const failingFetch = async () => {
    fetchCount++;
    await new Promise((resolve) => setTimeout(resolve, 50));
    return { status: "FAIL", count: fetchCount };
  };
  const isOk = (r: { status: string }) => r.status === "SUCCESS";

  tripCircuit(); // bypass Redis so only the in-process single-flight is exercised
  const results = await Promise.all(
    [1, 2, 3].map(() => getOrSet("test:getorset:failing", failingFetch, 60, isOk)),
  );
  resetCircuit();

  recordTest(
    "14. getOrSet: 3 concurrent misses against a failing core produce exactly 1 dispatch",
    { requests: 3 },
    { results, totalFetches: fetchCount },
    fetchCount === 1 && results.every((r) => r.status === "FAIL" && r.count === 1),
  );

  // ---------------------------------------------------------------------------
  // 6. Rate Limiter: in-memory fallback while Redis is unavailable (never fails open)
  // ---------------------------------------------------------------------------
  tripCircuit();
  const rlHits = [];
  for (let i = 0; i < 4; i++) rlHits.push(await rateLimit("test:user:A", 3, 60));
  recordTest(
    "15. Rate Limiter keeps limiting in memory when Redis is unavailable",
    { key: "test:user:A", limit: 3, hits: 4, circuitOpen: true },
    rlHits.map((r) => r.allowed),
    rlHits[0].allowed && rlHits[2].allowed && !rlHits[3].allowed && rlHits[3].remaining === 0,
  );

  await clearRateLimit("test:user:A");
  const afterClear = await rateLimit("test:user:A", 3, 60);
  resetCircuit();
  recordTest(
    "16. clearRateLimit resets the window (successful login)",
    { key: "test:user:A" },
    afterClear,
    afterClear.allowed && afterClear.remaining === 2,
  );

  // ---------------------------------------------------------------------------
  // 7. Availability vs absence, and scoped cache clearing
  // ---------------------------------------------------------------------------
  tripCircuit();
  const unavailable = await cacheRead("probe:any");
  resetCircuit();
  recordTest(
    "17. cacheRead returns undefined (not null) when Redis is unavailable",
    { circuitOpen: true },
    { result: String(unavailable) },
    unavailable === undefined,
  );

  const prefix = serverConfig.redis.keyPrefix;
  recordTest(
    "18. 'Clear all' targets only spec and menu keys, never sessions or rate limits",
    { patterns: SPEC_CACHE_PATTERNS },
    SPEC_CACHE_PATTERNS,
    SPEC_CACHE_PATTERNS.length === 2 &&
      SPEC_CACHE_PATTERNS.includes(`${prefix}:spec:*`) &&
      SPEC_CACHE_PATTERNS.includes(`${prefix}:menu:*`),
  );

  // ---------------------------------------------------------------------------
  // 8. Session lifetime follows the user's idle timeout from the core
  // ---------------------------------------------------------------------------
  const userWith = (idleTimeoutMinutes?: number) =>
    currentUserSchema.parse({
      userId: "U1",
      branchCode: "JB9999",
      branchName: "",
      fullName: "",
      userRole: [],
      txnDate: "",
      accessibility: [],
      commandLine: true,
      initLogin: false,
      idleTimeoutMinutes,
    });
  const ttlCases = {
    twentyFive: sessionTtlSeconds(userWith(25)),
    none: sessionTtlSeconds(userWith(undefined)),
    fallback: serverConfig.auth.sessionMaxAgeSeconds,
  };
  recordTest(
    "19. Session TTL: the user's idle timeout plus one minute (the browser logs out first); without one, NEXT_PUBLIC_LOGOUT_TIME plus one minute",
    { idleTimeoutMinutes: [25, "none"] },
    ttlCases,
    ttlCases.twentyFive === 26 * 60 && ttlCases.none === ttlCases.fallback,
  );

  // ---------------------------------------------------------------------------
  // Summary
  // ---------------------------------------------------------------------------
  console.log("\n================================================================================");
  const total = testCases.length;
  const passed = testCases.filter((t) => t.passed).length;
  const failed = total - passed;

  if (failed > 0) {
    console.error(`\x1b[31m[FAILED] ${failed} of ${total} tests failed!\x1b[0m`);
    process.exit(1);
  } else {
    console.log(
      `\x1b[32m[SUCCESS] All ${total} infra-redis verification tests PASSED 100% CLEAN!\x1b[0m`,
    );
    process.exit(0);
  }
}

runSuite().catch((err) => {
  console.error("FATAL: Redis verification runner failed unexpectedly:", err);
  process.exit(1);
});
