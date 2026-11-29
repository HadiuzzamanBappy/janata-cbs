/**
 * Automated Verification Suite for CBS Mock Core Engine & Database
 *
 * Clean, single-test per core concept with explicit Input and Output visualization:
 * 1. Gateway Runtime Mode Switch (isStaticMode)
 * 2. Database Router Table Resolution (resolveTable)
 * 3. Operator Authentication & Session Minting (loginProcess)
 * 4. Metamodel Form Schema Introspection (GMC on MODEL.CONFIG, GFC)
 * 5. Navigation Menu Tree Hierarchy (GUM)
 * 6. Versioned Presentation Configuration (FORM.CONFIG)
 * 7. Tabular Inquiry Rows (INQ)
 * 8. Sequence ID Allocation (GNI)
 * 9. Key ID List & Wildcard Search (SBI)
 * 10. Single Record Read in View Mode (S / SEE)
 * 11. Maker-Checker Lifecycle Status Mutation (PUT -> UA; PUT + 'D' -> DEL)
 * 12. Full Unary gRPC Wire Envelope Dispatch (mockProcess)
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

async function runSuite() {
  const { getMockProxyResponse, handleLogin, mockProcess } = await import("@mock/core");
  const { resolveTable } = await import("@mock/core/database-router");
  const { CbsControlTable } = await import("@/types");

  interface TestCase {
    title: string;
    input: unknown;
    output: unknown;
    passed: boolean;
    error?: string;
  }

  const testCases: TestCase[] = [];

  console.log("\n================================================================================");
  console.log("             CBS MOCK CORE ENGINE & FIXTURE DATABASE VERIFICATION               ");
  console.log("================================================================================");
  console.log(" Target Environment : Pure In-Memory Mock Core Simulator (@mock/core & @mock/db)");
  console.log(" Pattern            : Single Unique Test per Mock Core Function (0 Infra Coupling)");
  console.log("================================================================================");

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

  try {
    // 1. Database Router Table Resolution
    const inputTable = "ACCOUNT";
    const resolvedTable = resolveTable(inputTable);
    const tableOut = {
      physicalName: resolvedTable?.physicalName,
      prefix: resolvedTable?.prefix,
      totalRecords: resolvedTable?.getList().length,
    };
    recordTest(
      "1. Database Router Table Resolution",
      { controlName: inputTable },
      tableOut,
      resolvedTable?.physicalName === "AC_ACCOUNT",
    );

    // 2. Operator Authentication & Session Minting (Strict username + password)
    const loginInput = { clientId: "WEB-CLIENT", username: "ZZ028459", password: "password123" };
    const authRes = await handleLogin(loginInput);
    const authData = authRes.data as Record<string, unknown> | undefined;

    // Negative tests: wrong password and missing password must fail with 401
    const wrongPassRes = await handleLogin({
      clientId: "WEB-CLIENT",
      username: "ZZ028459",
      password: "wrong_password",
    });
    const noPassRes = await handleLogin({
      clientId: "WEB-CLIENT",
      username: "ZZ028459",
      password: "",
    });

    const authOut = {
      status: authRes.status,
      statusCode: authRes.statusCode,
      fullName: authData?.fullName,
      accessibility: authData?.accessibility,
      branchCode: authData?.branchCode,
      hasToken: Boolean(authData?.token),
      rejectsWrongPass: wrongPassRes.statusCode === 401,
      rejectsEmptyPass: noPassRes.statusCode === 401,
    };
    recordTest(
      "2. Operator Authentication & Session Minting",
      { username: loginInput.username, password: "***" },
      authOut,
      authRes.statusCode === 200 &&
        Array.isArray(authData?.accessibility) &&
        authData.accessibility.includes("R") &&
        wrongPassRes.statusCode === 401 &&
        noPassRes.statusCode === 401,
    );

    // 3. Password Change (CPW): verifies the current password, then the new one is the login secret
    const cpw = (currPass: string, newPass: string) =>
      getMockProxyResponse({
        requestType: "CPW",
        userId: "ST0284590",
        data: { currPass, newPass },
      } as Parameters<typeof getMockProxyResponse>[0]);
    const wrongCurrent = cpw("not-the-password", "Changed@123");
    const changed = cpw("password123", "Changed@123");
    const loginNew = await handleLogin({ username: "ST028459", password: "Changed@123" });
    const loginOld = await handleLogin({ username: "ST028459", password: "password123" });
    cpw("Changed@123", "password123"); // restore the fixture for later suites
    recordTest(
      "3. Password Change (CPW): wrong current password is rejected; the new password replaces the old",
      { user: "ST0284590", newPass: "***" },
      {
        wrongCurrent: wrongCurrent.statusCode,
        changed: changed.status,
        loginNew: loginNew.statusCode,
        loginOld: loginOld.statusCode,
      },
      wrongCurrent.status !== "SUCCESS" &&
        changed.status === "SUCCESS" &&
        loginNew.statusCode === 200 &&
        loginOld.statusCode === 401,
    );

    // 4. Metamodel Form Schema Introspection
    // 4a. Model record: GMC on MODEL.CONFIG keyed by the model name
    const modelGetInput = { requestType: "GMC", controlName: "MODEL.CONFIG", recordId: "ACCOUNT" };
    const modelGetRes = getMockProxyResponse("GMC", "MODEL.CONFIG", "ACCOUNT");
    const modelGetData = modelGetRes.data as Record<string, unknown> | undefined;
    const modelGetProps = (modelGetData?.PROPERTIES ?? modelGetData?.properties) as
      | unknown[]
      | undefined;
    recordTest(
      "4a. Model Record Read (GMC -> MODEL.CONFIG)",
      modelGetInput,
      {
        tableName: modelGetData?.TABLENAME ?? modelGetData?.tableName,
        propertiesCount: modelGetProps?.length,
      },
      modelGetRes.status === "SUCCESS" && Boolean(modelGetProps?.length),
    );

    // 4b. Form Configuration (when form layout version passed via GFC)
    const gfcFormInput = { requestType: "GFC", controlName: "USER,1.0.0" };
    const gfcFormRes = getMockProxyResponse("GFC", "USER,1.0.0");
    const gfcFormData = gfcFormRes.data as Record<string, unknown> | undefined;
    const formControl = gfcFormData?.FORMCONTROL as Record<string, unknown> | undefined;
    recordTest(
      "4b. Form Configuration Wire Presentation (GFC -> FORM.CONFIG)",
      gfcFormInput,
      {
        title: formControl?.title || gfcFormData?.title,
        hasFrmElements: Boolean(formControl?.frmElements || gfcFormData?.frmElements),
        sectionsCount: (
          ((formControl?.frmElements || gfcFormData?.frmElements) as Record<string, unknown>)
            ?.sections as unknown[]
        )?.length,
      },
      gfcFormRes.status === "SUCCESS" &&
        Boolean(formControl?.frmElements || gfcFormData?.frmElements),
    );

    // 5. Navigation Menu Tree Hierarchy (GUM Request Type)
    const menuTreeInput = { requestType: "GUM", controlName: "MENU.TREE" };
    const menuTreeRes = getMockProxyResponse("GUM", "MENU.TREE");
    const menuTreeData = menuTreeRes.data as { menuTree?: unknown[] } | undefined;
    const menuOut = {
      status: menuTreeRes.status,
      rootNodesCount: menuTreeData?.menuTree?.length,
      sampleRootNode: (menuTreeData?.menuTree?.[0] as { label?: string; name?: string })?.label,
    };
    recordTest(
      "5. Navigation Menu Tree Hierarchy (GUM)",
      menuTreeInput,
      menuOut,
      menuTreeRes.status === "SUCCESS" && Boolean(menuTreeData?.menuTree?.length),
    );

    // 6. Versioned Presentation Configuration (CONFIG.FORM S Mode)
    const formInput = { requestType: "S", controlName: "CONFIG.FORM", recordId: "USER,1.0.0" };
    const formRes = getMockProxyResponse("S", "CONFIG.FORM", "USER,1.0.0");
    const formData = formRes.data as Record<string, unknown> | undefined;
    const formOut = {
      recordId: formData?.recordId,
      title: formData?.title,
      targetModel: formData?.targetModel,
      sectionsCount: ((formData?.presentation as Record<string, unknown>)?.sections as unknown[])
        ?.length,
    };
    recordTest(
      "6. Versioned Presentation Configuration (CONFIG.FORM in S mode)",
      formInput,
      formOut,
      formRes.status === "SUCCESS" && formOut.targetModel === "USER",
    );

    // 7a. Tabular Inquiry Rows (INQ): the proxy sends the resolved controller, paging and full filter
    const inqRes = getMockProxyResponse("INQ", "USER");
    const inqPayload =
      (inqRes.data as { records?: Array<Record<string, unknown>>; total?: number } | undefined) ??
      {};
    const inqData = inqPayload.records ?? [];
    const branch = String(inqData[0]?.branchCode ?? "");
    const runFiltered = (queryString: unknown[]) =>
      ((
        getMockProxyResponse("INQ", "USER", "", { queryString }).data as
          | { records?: Array<Record<string, unknown>> }
          | undefined
      )?.records ?? []) as Array<Record<string, unknown>>;
    const page2 =
      (getMockProxyResponse("INQ", "USER", "", { queryString: [], curPage: 2, perPage: 1 }).data as
        | { records?: Array<Record<string, unknown>>; total?: number }
        | undefined) ?? {};
    const pinned = runFiltered([
      {
        selectFieldName: "branchCode",
        selectFieldType: "text",
        selectFieldOperator: "EQ",
        selectFieldValue: branch,
      },
    ]) as Array<Record<string, unknown>>;
    const nowhere = runFiltered([
      {
        selectFieldName: "branchCode",
        selectFieldType: "text",
        selectFieldOperator: "EQ",
        selectFieldValue: "NO.BRANCH",
      },
    ]);
    const unknownTable = getMockProxyResponse("INQ", "GET.EMP.INFO");
    recordTest(
      "7a. Tabular Inquiry Rows (INQ): rows of the controller table, filtered by queryString (branch pin applied); an inquiry ID is not a table",
      { controlName: "USER", filters: [`branchCode EQ ${branch}`, "branchCode EQ NO.BRANCH"] },
      {
        all: inqData.length,
        pinned: pinned.length,
        nowhere: nowhere.length,
        inquiryIdAsTable: unknownTable.status,
      },
      inqRes.status === "SUCCESS" &&
        inqData.length > 0 &&
        inqPayload.total === inqData.length &&
        (page2.records?.length ?? 0) <= 1 &&
        page2.total === inqData.length &&
        pinned.length > 0 &&
        pinned.every((r) => r.branchCode === branch) &&
        nowhere.length === 0 &&
        unknownTable.status === "RECORD_NOT_FOUND",
    );

    // 7b. Inquiry Definition Retrieval (S INQUIRY GET.ACCOUNT)
    const inqConfigInput = {
      requestType: "S",
      controlName: CbsControlTable.INQUIRY_CONFIG,
      recordId: "GET.ACCOUNT",
    };
    const inqConfigRes = getMockProxyResponse("S", CbsControlTable.INQUIRY_CONFIG, "GET.ACCOUNT");
    const inqConfigData = inqConfigRes.data as Record<string, unknown> | undefined;
    const inqConfigOut = {
      status: inqConfigRes.status,
      description: (inqConfigData?.INQInfo as Record<string, unknown>)?.description,
      columnsCount: (inqConfigData?.INQDef as unknown[])?.length,
      filtersCount: (inqConfigData?.INQSelectField as unknown[])?.length,
    };
    recordTest(
      "7b. Inquiry Definition Configuration (S INQUIRY GET.ACCOUNT)",
      inqConfigInput,
      inqConfigOut,
      inqConfigRes.status === "SUCCESS" &&
        Number(inqConfigOut.columnsCount) > 0 &&
        Number(inqConfigOut.filtersCount) > 0,
    );

    // 8. Sequence ID Allocation (GNI)
    const gniInput = { requestType: "GNI", controlName: "ACCOUNT" };
    const gniRes = getMockProxyResponse("GNI", "ACCOUNT");
    const gniData = gniRes.data as Record<string, unknown> | undefined;
    recordTest(
      "8. Sequence ID Allocation (GNI)",
      gniInput,
      gniData,
      gniRes.status === "SUCCESS" && String(gniData?.recordId).startsWith("AC"),
    );

    // 9. Key ID List & Wildcard Search (SBI - returns list of keys/IDs only)
    const sbiInput = { requestType: "SBI", controlName: "MODEL.CONFIG", recordId: "...AC..." };
    const sbiRes = getMockProxyResponse("SBI", "MODEL.CONFIG", "...AC...");
    const sbiKeys = sbiRes.data as string[] | undefined;
    recordTest(
      "9. Key ID List & Wildcard Search (SBI - returns keys only)",
      sbiInput,
      { matchesFound: sbiKeys?.length, keys: sbiKeys },
      sbiRes.status === "SUCCESS" && Array.isArray(sbiKeys) && sbiKeys.includes("ACCOUNT"),
    );

    // 10. Single Record Read in View Mode (S / SEE)
    const seeInput = { requestType: "S", controlName: "ACCOUNT", recordId: "AC1001" };
    const seeRes = getMockProxyResponse("S", "ACCOUNT", "AC1001");
    const seeData = seeRes.data as Record<string, unknown> | undefined;
    const seeOut = {
      recordId: seeData?.recordId,
      accountType: seeData?.accountType,
      currency: seeData?.currency,
      status: seeRes.status,
    };
    recordTest(
      "10. Single Record Read in View Mode (S / SEE)",
      seeInput,
      seeOut,
      seeRes.status === "SUCCESS" && seeOut.recordId === "AC1001",
    );

    // 10b. Single Record Read in Authorize Mode (GET / A from INAU)
    const seeAuthInput = {
      requestType: "GET",
      controlName: "USERS",
      recordFunction: "A",
      recordId: "AH0055210",
    };
    const seeAuthRes = getMockProxyResponse(seeAuthInput);
    const seeAuthData = seeAuthRes.data as Record<string, unknown> | undefined;
    recordTest(
      "10b. Single Record Read in Authorize Mode (GET / A from INAU)",
      seeAuthInput,
      {
        recordId: seeAuthData?.recordId,
        userName: seeAuthData?.userName,
        status: seeAuthRes.status,
      },
      seeAuthRes.status === "SUCCESS" &&
        seeAuthData?.recordId === "AH0055210" &&
        seeAuthData?.userName === "KAMAL HOSSAIN",
    );

    // 11. Maker-Checker Lifecycle Status Mutation (PUT -> UA)
    const putInput = {
      requestType: "PUT",
      controlName: "ACCOUNT",
      recordId: "AC9999",
      data: { balance: 50000 },
    };
    const putRes = getMockProxyResponse("PUT", "ACCOUNT", "AC9999", { balance: 50000 });
    const putData = putRes.data as Record<string, unknown> | undefined;
    const putOut = {
      recordId: putData?.recordId,
      RECORD_STATUS: putData?.RECORD_STATUS,
      balance: putData?.balance,
    };
    recordTest(
      "11. Maker-Checker Lifecycle Status Mutation (PUT -> UA)",
      putInput,
      putOut,
      putRes.status === "SUCCESS" && putOut.RECORD_STATUS === "UA",
    );

    // 11b. The screens delete with PUT + function 'D' (cbs.model().delete): that is a delete, not a save
    const delRes = getMockProxyResponse({
      requestType: "PUT",
      controlName: "ACCOUNT",
      recordFunction: "D",
      recordId: "AC9999",
    });
    const delStatus = (delRes.data as Record<string, unknown> | undefined)?.RECORD_STATUS;
    recordTest(
      "11b. Delete sent as PUT + 'D' writes DEL (not a UA re-save)",
      { requestType: "PUT", recordFunction: "D", recordId: "AC9999" },
      { status: delRes.status, RECORD_STATUS: delStatus },
      delRes.status === "SUCCESS" && delStatus === "DEL",
    );

    // 12. Full Unary gRPC Wire Envelope Dispatch (mockProcess)
    const rpcInput = {
      clientId: "WEB-CLIENT",
      requestType: "SBI",
      controlName: "BRANCH",
      recordFunction: "L",
      recordId: "",
      branchCode: "JB9999",
      userId: "ZZ028459",
    };
    const rpcRes = await mockProcess({
      ...rpcInput,
      idempotencyKey: "550e8400-e29b-41d4-a716-446655440000",
      authLevel: 1,
      data: {},
    });
    const rpcOut = {
      status: rpcRes.status,
      statusCode: rpcRes.statusCode,
      message: rpcRes.message,
      timestamp: rpcRes.timestamp,
    };
    recordTest(
      "12. Full Unary gRPC Wire Envelope Dispatch (mockProcess)",
      rpcInput,
      rpcOut,
      rpcRes.status === "SUCCESS" && rpcRes.statusCode === 200,
    );
  } finally {
    // Teardown
  }

  // Consolidated Summary
  const passedTests = testCases.filter((t) => t.passed).length;
  const failedTests = testCases.filter((t) => !t.passed).length;

  console.log("\n================================================================================");
  if (failedTests === 0) {
    console.log(`>>> SUCCESS: ALL ${passedTests} MOCK CORE CAPABILITIES VALIDATED 100% CLEAN! <<<`);
  } else {
    console.error(`>>> FAILURE: ${failedTests} TESTS FAILED! <<<`);
    process.exit(1);
  }
  console.log("================================================================================\n");
}

runSuite().catch((err: unknown) => {
  console.error("Runner failed:", err);
  process.exit(1);
});
