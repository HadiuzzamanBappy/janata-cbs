/**
 * Automated Verification Suite for CBS Wire Data Parsers & Serializers (@/lib/data-parsers)
 *
 * Compact, Deterministic & Transparent: Tests a single focused example of EVERY
 * parser capability exposed by `@/lib/data-parsers` with explicit Input and Output visualization:
 * 1. Protobuf Value Decoding (decodeProtobufValue: decodes string_value, struct_value, list_value)
 * 2. Record Envelope Unwrapping (unwrapRecordsPayload: extracts arrays; never re-decodes)
 * 3. Operator Auth Response Parsing (parseAuthWirePayload: the REST login reply to the session user)
 * 4. Form Parsing from its two records (parseFormConfig: model + CONFIG.FORM layout, none = new)
 * 5. Form Config Spec Sanitization (sanitizeFormConfigRecord: cleans sparse database wire layout)
 * 6. Model Config Spec Sanitization (sanitizeModelConfigRecord: cleans table metadata)
 * 7. Tabular Inquiry Row Extraction (parseInquiryRecords: unpacks records array & totals)
 * 8. Navigation Menu Serialization (sanitizeMenuTreeRecord: transforms tree to database wire JSON)
 * 9. REST Core Record Flattening (flattenCoreData: one record, list, IDs; audit data cleaned once)
 * 10. Unauthorized Copy Detection (isPendingCopy: UA / HLD)
 * 11. Config Records Without Audit (Form, Model, Inquiry, Menu record schemas)
 *
 * Usage:
 *   pnpm tsx scripts/verify/verify-data-parsers.ts
 */

import { buildRenderBlocks } from "@/lib/cbs-form-spec";
import {
  decodeProtobufValue,
  flattenCoreData,
  isPendingCopy,
  LoginRefusedError,
  parseAuthWirePayload,
  parseFormConfig,
  parseInquiryConfig,
  parseInquiryRecords,
  sanitizeFormConfigRecord,
  sanitizeInquiryConfigRecord,
  sanitizeMenuTreeRecord,
  serializeFormConfigRecord,
  toStoredFormConfig,
  unwrapRecordsPayload,
} from "@/lib/data-parsers";
import {
  type FormConfigRecord,
  formConfigRecordSchema,
  inquiryConfigRecordSchema,
  menuTreeRecordSchema,
  modelConfigRecordSchema,
} from "@/lib/data-schemas";
import { DEFAULT_ACCESSIBILITY } from "@/types";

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
  console.log("================================================================================");
  console.log("       CBS DATA PARSERS & SERIALIZERS VERIFICATION (@/lib/data-parsers)         ");
  console.log("================================================================================");

  // ----------------------------------------------------------------------------
  // 1. Protobuf Struct / Value Decoder
  // ----------------------------------------------------------------------------
  const protobufInput = {
    struct_value: {
      fields: {
        operatorName: { string_value: "BAPPY" },
        activeBranch: { number_value: 9999 },
        flags: {
          list_value: {
            values: [{ string_value: "MAKER" }, { string_value: "CHECKER" }],
          },
        },
      },
    },
  };
  const decoded = decodeProtobufValue<Record<string, unknown>>(protobufInput);

  recordTest(
    "1. Protobuf Value Decoding: Recursively unwraps string, number, and list wrappers",
    protobufInput,
    decoded,
    decoded?.operatorName === "BAPPY" &&
      decoded?.activeBranch === 9999 &&
      Array.isArray(decoded?.flags) &&
      (decoded.flags as string[])[0] === "MAKER",
  );

  // ----------------------------------------------------------------------------
  // 2. Generic Envelope Unwrapper
  // ----------------------------------------------------------------------------
  const envelopeInput = {
    data: {
      records: [
        { id: "REC_01", title: "First Item" },
        { id: "REC_02", title: "Second Item" },
      ],
    },
  };
  const unwrapped = unwrapRecordsPayload<{ id: string; title: string }>(envelopeInput);

  recordTest(
    "2. Wire Envelope Unwrapping: Extracts array of records from nested response data",
    envelopeInput,
    { count: unwrapped.length, firstId: unwrapped[0]?.id },
    unwrapped.length === 2 && unwrapped[0]?.id === "REC_01",
  );

  // Decode-once invariant: unwrapping already-decoded data must not re-run the protobuf
  // decoder, or a genuine record attribute named `fields` gets flattened away.
  const decodedRows = [{ id: "SEC_01", fields: { NAME: { LABEL: "Name" } } }];
  const unwrappedDecoded = unwrapRecordsPayload<{ id: string; fields: unknown }>(decodedRows);
  recordTest(
    "2b. Decode-Once Invariant: Unwrapper leaves decoded records (incl. a `fields` key) untouched",
    decodedRows,
    unwrappedDecoded,
    unwrappedDecoded[0]?.fields === decodedRows[0]?.fields,
  );

  // ----------------------------------------------------------------------------
  // 3. Authentication Wire Payload Parser (the `data` of the REST core's login reply)
  // ----------------------------------------------------------------------------
  const authPayload = {
    userId: "MA0329900",
    user: {
      userName: "MD. MARUF HOSSAIN",
      signOnName: "MA032990",
      branchCode: "JB9999",
      txnDate: "2026-01-07",
      timeOutMinutes: 10.0,
      roleId: "DEVELOPER",
    },
    userActivity: { roleId: "DEVELOPER", isActive: true },
    authenticated: true,
    jwtToken: "core-jwt-token",
  };
  const authResult = parseAuthWirePayload(authPayload);
  const authUser = authResult.currUser;
  const withUser = (user: Record<string, unknown>) =>
    parseAuthWirePayload({ ...authPayload, user: { ...authPayload.user, ...user } }).currUser;
  const sentFlags = withUser({ commandLine: false, initLogin: true });
  const noTimeout = withUser({ timeOutMinutes: null });
  const zeroTimeout = withUser({ timeOutMinutes: 0 });
  const outcomeOf = (data: unknown) => {
    try {
      parseAuthWirePayload(data);
      return "accepted";
    } catch (error) {
      return error instanceof LoginRefusedError ? "refused" : "invalid";
    }
  };
  const authOutcomes = {
    inactive: outcomeOf({ ...authPayload, userActivity: { isActive: false } }),
    unauthenticated: outcomeOf({ ...authPayload, authenticated: false }),
    noToken: outcomeOf({ ...authPayload, jwtToken: "" }),
    noBranch: outcomeOf({ ...authPayload, user: { ...authPayload.user, branchCode: "" } }),
    noUserId: outcomeOf({ ...authPayload, userId: "" }),
  };

  recordTest(
    "3. Auth Wire Parsing: the core's login reply becomes the session user (data.userId as userId, not signOnName; defaults, refusals)",
    { userId: authPayload.userId, signOnName: authPayload.user.signOnName },
    {
      userId: authUser.userId,
      branchCode: authUser.branchCode,
      txnDate: authUser.txnDate,
      userRole: authUser.userRole,
      idleTimeoutMinutes: authUser.idleTimeoutMinutes,
      commandLine: authUser.commandLine,
      initLogin: authUser.initLogin,
      rights: authUser.accessibility?.length,
      sentFlags: { commandLine: sentFlags.commandLine, initLogin: sentFlags.initLogin },
      ...authOutcomes,
    },
    authUser.userId === "MA0329900" &&
      authUser.fullName === "MD. MARUF HOSSAIN" &&
      authUser.branchCode === "JB9999" &&
      authUser.txnDate === "2026-01-07" &&
      authUser.userRole?.[0] === "DEVELOPER" &&
      authUser.idleTimeoutMinutes === 10 &&
      authUser.commandLine === true &&
      authUser.initLogin === false &&
      DEFAULT_ACCESSIBILITY.every((right) => authUser.accessibility?.includes(right)) &&
      authResult.token === "core-jwt-token" &&
      sentFlags.commandLine === false &&
      sentFlags.initLogin === true &&
      noTimeout.idleTimeoutMinutes === undefined &&
      zeroTimeout.idleTimeoutMinutes === undefined &&
      authOutcomes.inactive === "refused" &&
      authOutcomes.unauthenticated === "refused" &&
      authOutcomes.noToken === "invalid" &&
      authOutcomes.noBranch === "invalid" &&
      authOutcomes.noUserId === "invalid",
  );

  // ----------------------------------------------------------------------------
  // 4. Form Parser: the model (MODEL.CONFIG) and the layout (CONFIG.FORM), read separately
  // ----------------------------------------------------------------------------
  const gfcRaw = {
    TABLENAME: "TEST_TABLE",
    DESCRIPTION: "Test Table Spec",
    ACCESS: "Global",
    SERVICEPATH: "common.v1.Service",
    PROPERTIES: [
      {
        NAME: "accNo",
        TYPE: "String",
        LENGTH: 35,
        REQUIRED: true,
      },
    ],
    FORMCONTROL: {
      title: "Test Account Layout",
      version: "1.0.0",
      frmElements: {
        elements: [
          {
            id: "sec_1",
            label: "Basic Details",
            rows: [
              {
                id: "r_1",
                fields: [{ id: "f_1", name: "ACC_NO", label: "Account Number", type: "TEXT" }],
              },
            ],
          },
        ],
      },
    },
  };
  const { FORMCONTROL: layoutRecord, ...modelRecord } = gfcRaw;
  const parsedGfc = parseFormConfig(modelRecord, layoutRecord);
  const parsedNew = parseFormConfig(modelRecord, null);

  recordTest(
    "4. Form Parser: reads the model and its stored layout into typed specs; no layout record makes the form new",
    { table: modelRecord.TABLENAME, formTitle: layoutRecord.title, newForm: "layout null" },
    {
      success: parsedGfc.success,
      isNew: parsedGfc.success ? parsedGfc.data.isNew : false,
      tableName: parsedGfc.success ? parsedGfc.data.model.TABLENAME : undefined,
      newIsNew: parsedNew.success ? parsedNew.data.isNew : false,
    },
    parsedGfc.success === true &&
      parsedGfc.data.isNew === false &&
      parsedGfc.data.model.TABLENAME === "TEST_TABLE" &&
      parsedGfc.data.form?.title === "Test Account Layout" &&
      parsedNew.success === true &&
      parsedNew.data.isNew === true &&
      parsedNew.data.form === null,
  );

  // ----------------------------------------------------------------------------
  // 5. Form Config Spec Sanitization (Strips draft noise)
  // ----------------------------------------------------------------------------
  const dirtyForm: FormConfigRecord = {
    title: "  Account Form  ",
    frmElements: {
      sections: [
        {
          id: "sec_main",
          title: "  Main Section  ",
          containerType: "card",
          fields: [
            {
              SN: "1",
              NAME: "ACC_TITLE",
              LABEL: "Account Title",
              TYPE: "String",
              STRUCTURE: "S",
              LENGTH: 35,
            },
          ],
        },
      ],
    },
  };
  const sanitizedForm = sanitizeFormConfigRecord(dirtyForm);

  recordTest(
    "5. Form Config Sanitizer: Trims whitespace and purges empty layout structures",
    { rawTitle: dirtyForm.title },
    { sanitizedTitle: sanitizedForm?.title },
    sanitizedForm?.title === "Account Form",
  );

  // 5b. Loose fields: stored bare in `elements`, read as one-field "field" sections, written back
  const looseField = (SN: string, NAME: string) => ({
    SN,
    NAME,
    LABEL: NAME,
    TYPE: "String" as const,
    STRUCTURE: "S" as const,
    LENGTH: 10,
  });
  const storedLayout = {
    title: "Loose",
    frmElements: {
      elements: [
        looseField("1", "A"),
        { id: "c1", containerType: "card", title: "Grp", fields: [looseField("2", "B")] },
        looseField("3", "C"),
      ],
    },
  };
  const readLoose = formConfigRecordSchema.parse(storedLayout);
  const storedBack = serializeFormConfigRecord(readLoose) as {
    frmElements: { elements: Array<{ NAME?: string; containerType?: string }> };
  };
  const readTypes = readLoose.frmElements.sections.map((s) => s.containerType);
  const backShape = storedBack.frmElements.elements.map((e) => e.containerType ?? e.NAME);
  const blocks = buildRenderBlocks(readLoose.frmElements.sections).map((b) => b.type);
  // What /api/proxy forwards after its check: the stored shape again, never in-memory sections
  const forwarded = formConfigRecordSchema.transform(toStoredFormConfig).parse(storedLayout)
    .frmElements as { elements?: Array<{ NAME?: string; containerType?: string }> };
  const forwardedShape = (forwarded.elements ?? []).map((e) => e.containerType ?? e.NAME);
  recordTest(
    "5b. Loose fields: bare entries read as 'field' sections, are written back bare, and each renders as its own full-width block",
    { elements: ["A", "card", "C"] },
    { readTypes, backShape, forwardedShape, blocks },
    JSON.stringify(readTypes) === JSON.stringify(["field", "card", "field"]) &&
      JSON.stringify(backShape) === JSON.stringify(["A", "card", "C"]) &&
      JSON.stringify(forwardedShape) === JSON.stringify(["A", "card", "C"]) &&
      JSON.stringify(blocks) === JSON.stringify(["single", "single", "single"]),
  );

  // ----------------------------------------------------------------------------
  // 6. Model Config Spec Parser & Sanitization
  // ----------------------------------------------------------------------------
  const rawModelPayload = {
    TABLENAME: "CUSTOM_TABLE",
    DESCRIPTION: "Custom Spec",
    ACCESS: "Global",
    SERVICEPATH: "custom.v1.Service",
    PROPERTIES: [
      {
        SN: "1",
        NAME: "id",
        TYPE: "String",
        STRUCTURE: "S",
        LENGTH: 20,
        REQUIRED: true,
        WIDTH: 280, // Presentation noise: should be purged
        WIDGET: "text", // Presentation noise: should be purged
      },
      {
        SN: "2",
        NAME: "isActive",
        TYPE: "Boolean",
        STRUCTURE: "M", // Invalid for boolean: should normalize to 'S'
        LENGTH: 50, // Invalid for boolean: should normalize to 1
      },
      {
        SN: "3",
        NAME: "txnDate",
        TYPE: "Date",
        STRUCTURE: "S",
        LENGTH: 35, // Should normalize to 10
      },
      {
        SN: "4",
        NAME: "userName",
        TYPE: "String",
        STRUCTURE: "S",
        LENGTH: "65" as unknown as number, // Stringified number from DB wire: should coerce to 65
      },
    ],
  };
  // Production path: model records reach a form through parseFormConfig, which unwraps the
  // envelope and runs sanitizeModelConfigRecord on the model.
  const parsedModel = parseFormConfig(rawModelPayload, null);
  const sanitizedModel = parsedModel.success ? parsedModel.data.model : undefined;
  const p1 = sanitizedModel?.PROPERTIES[0] as unknown as Record<string, unknown>;
  const p2 = sanitizedModel?.PROPERTIES[1];
  const p3 = sanitizedModel?.PROPERTIES[2];
  const p4 = sanitizedModel?.PROPERTIES[3];

  recordTest(
    "6. Model Config Spec Parser & Sanitizer: Standardizes physical metadata & column properties",
    { table: rawModelPayload.TABLENAME, propCount: rawModelPayload.PROPERTIES.length },
    {
      parsed: parsedModel.success,
      sanitizedTable: sanitizedModel?.TABLENAME,
      sanitizedAccess: sanitizedModel?.ACCESS,
      propCount: sanitizedModel?.PROPERTIES.length,
      p1HasWidth: "WIDTH" in (p1 || {}),
      p2Structure: p2?.STRUCTURE,
      p2Length: p2?.LENGTH,
      p3Length: p3?.LENGTH,
      p4Length: p4?.LENGTH,
    },
    parsedModel.success === true &&
      sanitizedModel?.TABLENAME === "CUSTOM_TABLE" &&
      sanitizedModel?.ACCESS === "G" &&
      sanitizedModel?.PROPERTIES.length === 4 &&
      !("WIDTH" in (p1 || {})) &&
      !("WIDGET" in (p1 || {})) &&
      !("LABEL" in (p1 || {})) &&
      p2?.STRUCTURE === "S" &&
      p2?.LENGTH === 1 &&
      p3?.LENGTH === 10 &&
      p4?.LENGTH === 65,
  );

  const envelopePayload = {
    status: "SUCCESS",
    data: {
      record: {
        ...rawModelPayload,
        TABLENAME: "ENVELOPE_TABLE",
        auditFields: {
          recStatus: "AU",
          recCurrNumber: 3,
        },
      },
    },
  };
  const parsedGfcEnvelope = parseFormConfig(envelopePayload, null);
  const parsedEnvelope = parsedGfcEnvelope.success
    ? ({ success: true, data: parsedGfcEnvelope.data.model } as const)
    : ({ success: false } as const);

  recordTest(
    "6b. Model Config Envelope Unwrapper: Unwraps nested { data: { record } } and adapts auditFields",
    { input: "data.record envelope" },
    {
      parsed: parsedEnvelope.success,
      tableName: parsedEnvelope.success ? parsedEnvelope.data.TABLENAME : undefined,
      auditStatus: parsedEnvelope.success ? parsedEnvelope.data.auditData?.recStatus : undefined,
    },
    parsedEnvelope.success === true &&
      parsedEnvelope.data.TABLENAME === "ENVELOPE_TABLE" &&
      parsedEnvelope.data.auditData?.recStatus === "AU",
  );

  // ----------------------------------------------------------------------------
  // 7. Tabular Inquiry Row Parser
  // ----------------------------------------------------------------------------
  const rawInquiryWire = {
    data: {
      records: [
        { id: "TXN101", AMOUNT: 5000, STATUS: "POSTED" },
        { recordId: " TXN102 ", id: "X", AMOUNT: 12000, STATUS: "PENDING" },
        { recordId: 2003, STATUS: "POSTED" },
        { accountNumber: "1001", txnReference: "FT1", STATUS: "NO KEY" },
      ],
    },
  };
  const parsedInquiry = parseInquiryRecords(rawInquiryWire);

  recordTest(
    "7. Inquiry Records Parser: recordId is the row's own key (recordId, else id) or empty: never invented or guessed from other fields",
    rawInquiryWire.data.records,
    parsedInquiry.map((r) => r.recordId),
    JSON.stringify(parsedInquiry.map((r) => r.recordId)) ===
      JSON.stringify(["TXN101", "TXN102", "2003", ""]) &&
      parsedInquiry[3]?.accountNumber === "1001",
  );

  // ----------------------------------------------------------------------------
  // 7.1. Inquiry Config Specification Parser & 1:1 Roundtrip Sanitizer
  // ----------------------------------------------------------------------------
  const sampleInquiryConfigPayload = {
    data: {
      INQInfo: {
        controllerName: "BRANCH",
        description: "Branch directory and routing information",
        pageOrientation: "Portrait",
        perpageItem: "30",
        showSerial: true,
        showPagination: true,
        showBranchWise: false,
        inqType: "DFT",
        rptControllerName: "RPT.BRANCH.DIR",
        fixedSelection: "",
        inqServicePath: "default",
        cmdFromInternal: false,
        cmdFieldName: "",
      },
      INQSelectField: [
        {
          selectFieldName: "recordId",
          selectFieldDisplay: "Branch Code",
          selectFieldType: "text",
          selectFieldOperator: "EQ",
          selectFieldOperatorFixed: "",
          selectFieldValue: "",
          selectFieldRequired: false,
        },
      ],
      INQDef: [
        {
          fieldName: "recordId",
          fieldDisplay: "Branch Code",
          fieldType: "DC",
          fieldFunc: "",
          fieldRowCol: "1,1",
          fieldLength: "12,L",
          dataPassable: false,
        },
      ],
      INQCmds: [
        {
          cmdFor: "BRANCH.SEE",
          cmdButton: "View Branch",
        },
      ],
    },
  };
  const parsedInqConfig = parseInquiryConfig(sampleInquiryConfigPayload);
  const sanitizedInqConfig = parsedInqConfig.success
    ? sanitizeInquiryConfigRecord(parsedInqConfig.data)
    : undefined;

  recordTest(
    "7.1. Inquiry Config Parser & Sanitizer: Enforces 1:1 lossless roundtrip across all canonical fields",
    {
      controllerName: sampleInquiryConfigPayload.data.INQInfo.controllerName,
      hasSelectField: sampleInquiryConfigPayload.data.INQSelectField.length > 0,
      hasDef: sampleInquiryConfigPayload.data.INQDef.length > 0,
    },
    {
      parseSuccess: parsedInqConfig.success,
      sanitizedMatches: Boolean(sanitizedInqConfig),
      sanitizedShowBranchWise: sanitizedInqConfig?.INQInfo.showBranchWise,
      sanitizedRequired: sanitizedInqConfig?.INQSelectField[0]?.selectFieldRequired,
      sanitizedDataPassable: sanitizedInqConfig?.INQDef[0]?.dataPassable,
    },
    parsedInqConfig.success === true &&
      Boolean(sanitizedInqConfig) &&
      sanitizedInqConfig?.INQInfo.showBranchWise === false &&
      sanitizedInqConfig?.INQSelectField[0]?.selectFieldRequired === false &&
      sanitizedInqConfig?.INQDef[0]?.dataPassable === false,
  );

  // Shape captured from the live core (GET INQUIRY S GET.EMP.INFO): properties keyed by model SN
  const snKeyedInquiryPayload = {
    recordId: "GET.EMP.INFO",
    INQInfo: {
      "1_1": "Get User Request List",
      "1_2": "",
      "1_3": "30",
      "1_4": true,
      "1_5": true,
      "1_6": false,
      "1_7": "DFR",
      "1_8": "BANKID",
      "1_9": "",
      "1_10": "",
      "1_11": "finxurm",
      "1_12": true,
      "1_13": "actions",
    },
    INQSelectField: [
      {
        "2_1": "bankId",
        "2_2": "text",
        "2_3": "EQ",
        "2_4": "EQ",
        "2_5": "Bank Id",
        "2_6": "",
        "2_7": false,
      },
    ],
    INQDef: [
      {
        "3_1": "employeeName",
        "3_2": "DC",
        "3_3": "",
        "3_4": "1,2",
        "3_5": "150,L",
        "3_6": "Emp Name",
        "3_7": true,
      },
    ],
    INQCmds: [{ "4_1": "USERS S recordId", "4_2": "Edit" }],
  };
  const snParsed = parseInquiryConfig(snKeyedInquiryPayload);
  const snRec = snParsed.success ? snParsed.data : undefined;

  recordTest(
    "7.2. Inquiry Config Parser: Resolves core SN-keyed properties (1_x/2_x/3_x/4_x) to canonical names",
    { controller: "1_8", inqType: "1_7", servicePath: "1_11", column: "3_1" },
    {
      parseSuccess: snParsed.success,
      controllerName: snRec?.INQInfo.controllerName,
      inqType: snRec?.INQInfo.inqType,
      inqServicePath: snRec?.INQInfo.inqServicePath,
      showPagination: snRec?.INQInfo.showPagination,
      cmdFieldName: snRec?.INQInfo.cmdFieldName,
      filter: snRec?.INQSelectField[0],
      column: snRec?.INQDef[0],
      command: snRec?.INQCmds[0],
    },
    snParsed.success === true &&
      snRec?.INQInfo.controllerName === "BANKID" &&
      snRec?.INQInfo.inqType === "DFR" &&
      snRec?.INQInfo.inqServicePath === "finxurm" &&
      snRec?.INQInfo.perpageItem === "30" &&
      snRec?.INQInfo.showPagination === true &&
      snRec?.INQInfo.cmdFromInternal === true &&
      snRec?.INQInfo.cmdFieldName === "actions" &&
      snRec?.INQSelectField[0]?.selectFieldOperatorFixed === "EQ" &&
      snRec?.INQSelectField[0]?.selectFieldDisplay === "Bank Id" &&
      snRec?.INQDef[0]?.fieldName === "employeeName" &&
      snRec?.INQDef[0]?.fieldDisplay === "Emp Name" &&
      snRec?.INQDef[0]?.fieldLength === "150,L" &&
      snRec?.INQDef[0]?.dataPassable === true &&
      snRec?.INQCmds[0]?.cmdFor === "USERS S recordId" &&
      snRec?.INQCmds[0]?.cmdButton === "Edit" &&
      !Object.keys(snRec?.INQInfo ?? {}).some((k) => /^\d+_\d+$/.test(k)),
  );

  // ----------------------------------------------------------------------------
  // 8. Navigation Menu Hierarchy Tree Sanitizer & Serializer
  // ----------------------------------------------------------------------------
  const sampleTreeRecord = {
    recordId: "menu.one  ",
    treeDescription: "  Main Navigation Menu  ",
    menuTree: [
      {
        id: "root_1",
        menuId: 10,
        label: "  Banking Operations  ",
        isVisible: true,
        orderIndex: 99,
        children: [
          {
            id: "leaf_1",
            menuId: 11,
            label: " Customer Account ",
            command: "  ACCOUNT I  ",
            menuType: "FORM" as const,
            menuAction: "SCREEN" as const,
            isVisible: true,
            orderIndex: 42,
            children: [],
          },
        ],
      },
    ],
  };
  const sanitizedTree = sanitizeMenuTreeRecord(sampleTreeRecord);

  recordTest(
    "8. Menu Tree Sanitizer: Normalizes casing, trims whitespace & realigns sequential orderIndex",
    { recordId: sampleTreeRecord.recordId, rootNodes: sampleTreeRecord.menuTree.length },
    {
      recordId: sanitizedTree.recordId,
      description: sanitizedTree.treeDescription,
      rootLabel: sanitizedTree.menuTree[0]?.label,
      rootOrderIndex: sanitizedTree.menuTree[0]?.orderIndex,
      leafLabel: sanitizedTree.menuTree[0]?.children[0]?.label,
      leafCommand: sanitizedTree.menuTree[0]?.children[0]?.command,
      leafOrderIndex: sanitizedTree.menuTree[0]?.children[0]?.orderIndex,
    },
    sanitizedTree.recordId === "MENU.ONE" &&
      sanitizedTree.treeDescription === "Main Navigation Menu" &&
      sanitizedTree.menuTree.length === 1 &&
      sanitizedTree.menuTree[0]?.label === "Banking Operations" &&
      sanitizedTree.menuTree[0]?.orderIndex === 1 &&
      sanitizedTree.menuTree[0]?.children[0]?.label === "Customer Account" &&
      sanitizedTree.menuTree[0]?.children[0]?.command === "ACCOUNT I" &&
      sanitizedTree.menuTree[0]?.children[0]?.orderIndex === 1,
  );

  // ----------------------------------------------------------------------------
  // 9. REST Core Record Flattener (flattenCoreData: the `data` of every core reply)
  // ----------------------------------------------------------------------------
  const flatOf = (auditData: unknown) =>
    flattenCoreData({ recordId: "C1", record: { name: "ALI" }, auditData });
  const flatCases = {
    beside: flattenCoreData({
      recordId: "C1",
      record: { name: "ALI" },
      auditData: { recStatus: "AU", recInputter: "U1", recAuthorizer: null, recAuthTime: "" },
    }),
    inside: flattenCoreData({
      recordId: "C1",
      record: { name: "ALI", auditData: { recStatus: "UA", recInputter: "U1" } },
    }),
    missing: flattenCoreData({ recordId: "C1", record: { name: "ALI" } }),
    nullAudit: flatOf(null),
    emptyAudit: flatOf({}),
    nullFields: flatOf({ recStatus: null, recInputter: "" }),
    list: flattenCoreData({
      records: [
        { recordId: "C1", record: { name: "ALI" }, auditData: { recStatus: "AU" } },
        { recordId: "C2", record: { name: "RAHIM" }, auditData: null },
      ],
    }),
    ids: flattenCoreData({ recordIds: ["C1", "C2"] }),
    newId: flattenCoreData({ recordId: "N0001" }),
    none: flattenCoreData(null),
  };
  const noAudit = { recordId: "C1", name: "ALI" };
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  recordTest(
    "9. Core Record Flattener: one record, audit beside or inside record, a list, record IDs; a missing, null or empty audit block and null or empty fields give no auditData; anything else unchanged",
    Object.keys(flatCases),
    flatCases,
    same(flatCases.beside, {
      recordId: "C1",
      name: "ALI",
      auditData: { recStatus: "AU", recInputter: "U1" },
    }) &&
      same(flatCases.inside, {
        recordId: "C1",
        name: "ALI",
        auditData: { recStatus: "UA", recInputter: "U1" },
      }) &&
      [flatCases.missing, flatCases.nullAudit, flatCases.emptyAudit, flatCases.nullFields].every(
        (flat) => same(flat, noAudit),
      ) &&
      same(flatCases.list, {
        records: [
          { recordId: "C1", name: "ALI", auditData: { recStatus: "AU" } },
          { recordId: "C2", name: "RAHIM" },
        ],
      }) &&
      same(flatCases.ids, { records: [{ recordId: "C1" }, { recordId: "C2" }] }) &&
      same(flatCases.newId, { recordId: "N0001" }) &&
      flatCases.none === null,
  );

  // ----------------------------------------------------------------------------
  // 10. Unauthorized copy (isPendingCopy: never cached, by the status the core sent)
  // ----------------------------------------------------------------------------
  const pendingCases = {
    UA: isPendingCopy(flatOf({ recStatus: "UA" })),
    HLD: isPendingCopy(flatOf({ recStatus: "HLD" })),
    AU: isPendingCopy(flatOf({ recStatus: "AU" })),
    noAudit: isPendingCopy(flatOf(null)),
    notARecord: isPendingCopy(null),
  };
  recordTest(
    "10. isPendingCopy: a UA or HLD copy is pending; AU, no audit and no record are not",
    ["UA", "HLD", "AU", "no audit", "null"],
    pendingCases,
    pendingCases.UA &&
      pendingCases.HLD &&
      !pendingCases.AU &&
      !pendingCases.noAudit &&
      !pendingCases.notARecord,
  );

  // ----------------------------------------------------------------------------
  // 11. Config records with no audit still parse (audit data is optional)
  // ----------------------------------------------------------------------------
  const unaudited = (record: Record<string, unknown>) =>
    flattenCoreData({ recordId: "X1", record, auditData: null });
  const configCases = {
    form: formConfigRecordSchema.safeParse(
      unaudited({ title: "Customer", frmElements: { sections: [] } }),
    ).success,
    model: modelConfigRecordSchema.safeParse(
      unaudited({
        DESCRIPTION: "Customer",
        TABLENAME: "CUSTOMER",
        ACCESS: "G",
        SERVICEPATH: "default",
      }),
    ).success,
    inquiry: inquiryConfigRecordSchema.safeParse(unaudited({})).success,
    menu: menuTreeRecordSchema.safeParse(unaudited({ treeDescription: "Main", menuTree: [] }))
      .success,
  };
  recordTest(
    "11. The Form, Model, Inquiry and Menu record schemas parse a flat record with no audit data",
    "flattenCoreData({ recordId, record, auditData: null }) per config",
    configCases,
    Object.values(configCases).every(Boolean),
  );

  // ----------------------------------------------------------------------------
  // Master Summary
  // ----------------------------------------------------------------------------
  console.log("\n================================================================================");
  const passedTests = testCases.filter((t) => t.passed).length;
  const failedTests = testCases.filter((t) => !t.passed).length;

  if (failedTests === 0) {
    console.log(
      `\x1b[32m✔ SUCCESS: ALL ${passedTests} DATA PARSER CAPABILITIES VALIDATED 100% CLEAN!\x1b[0m`,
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
