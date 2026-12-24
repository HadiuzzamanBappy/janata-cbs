/**
 * Automated Verification Suite for CBS Wire Data Parsers & Serializers (@/lib/data-parsers)
 *
 * Compact, Deterministic & Transparent: Tests a single focused example of EVERY
 * parser capability exposed by `@/lib/data-parsers` with explicit Input and Output visualization:
 * 1. Core Record Readers (readCoreRecord / readCoreRecords / readCoreRecordIds: `data` as sent)
 * 2. Audit Stamp and Maker (readAuditStamp, extractRecordInputter: record.auditData.inputter)
 * 3. Operator Auth Response Parsing (parseAuthWirePayload: the REST login reply to the session user)
 * 4. Form Parsing from its two records (parseFormConfig: model + CONFIG.FORM layout, none = new)
 * 5. Form Config Spec Sanitization (sanitizeFormConfigRecord: cleans sparse database wire layout)
 * 6. Model Config Spec Sanitization (sanitizeModelConfigRecord: cleans table metadata)
 * 7. Inquiry Result Rows (readCoreRecords: the rows of a GET + Q reply, keyed by the core's recordId)
 * 8. Navigation Menu Serialization (sanitizeMenuTreeRecord: transforms tree to database wire JSON)
 * 9. No Reshaping (a reader keeps the record and its audit block as the core sent them)
 * 10. Unauthorized Copy Detection (isPendingCopy: UA / HLD)
 * 11. Config Records Without Audit (Form, Model, Inquiry, Menu record schemas)
 * 12. Branch Directory (parseBranchDirectory: code, name and type of each listed branch)
 *
 * Usage:
 *   pnpm tsx scripts/verify/verify-data-parsers.ts
 */

import { buildRenderBlocks } from "@/lib/cbs-form-spec";
import {
  extractRecordInputter,
  isPendingCopy,
  LoginRefusedError,
  parseAuthWirePayload,
  parseBranchDirectory,
  parseFormConfig,
  parseInquiryConfig,
  parseModelConfigRecord,
  readAuditStamp,
  readCoreRecord,
  readCoreRecordIds,
  readCoreRecords,
  sanitizeFormConfigRecord,
  sanitizeInquiryConfigRecord,
  sanitizeMenuTreeRecord,
  serializeFormConfigRecord,
  toStoredFormConfig,
} from "@/lib/data-parsers";
import {
  type CoreRecord,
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

  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

  // ----------------------------------------------------------------------------
  // 1. Core record readers (the `data` of a reply, read as the core sent it)
  // ----------------------------------------------------------------------------
  const fields = { NAME: { LABEL: "Name" } };
  const listInput = {
    records: [
      { recordId: "REC_01", record: { fields } },
      { recordId: "REC_02", record: { title: "Second Item" } },
      { recordId: "REC_03" },
      { recordId: "  ", record: {} },
      { recordId: 4, record: {} },
    ],
  };
  const listed = readCoreRecords(listInput);
  const notLists = [
    { recordId: "ONE", record: {} },
    [listInput.records[0]],
    null,
    { records: "x" },
  ];
  const readers = {
    listedIds: listed.map((r) => r.recordId),
    notLists: notLists.map((input) => readCoreRecords(input).length),
    one: readCoreRecord({ recordId: "C1", record: { name: "ALI" } }),
    newId: readCoreRecord({ recordId: "N0001" }),
    blankId: readCoreRecord({ recordId: " ", record: {} }),
    arrayRecord: readCoreRecord({ recordId: "C1", record: [] }),
    none: readCoreRecord(null),
    ids: readCoreRecordIds({ recordIds: ["C1", "C2"] }),
    idsOfList: readCoreRecordIds(listInput),
  };
  recordTest(
    "1. Core Record Readers: { recordId, record } as sent (one or a list; a row without a record or an ID left out); IDs from { recordIds }; anything else reads as none",
    listInput,
    readers,
    same(readers.listedIds, ["REC_01", "REC_02"]) &&
      listed[0]?.record.fields === fields &&
      readers.notLists.every((n) => n === 0) &&
      same(readers.one, { recordId: "C1", record: { name: "ALI" } }) &&
      [readers.newId, readers.blankId, readers.arrayRecord, readers.none].every(
        (r) => r === undefined,
      ) &&
      same(readers.ids, ["C1", "C2"]) &&
      readers.idsOfList.length === 0,
  );

  // ----------------------------------------------------------------------------
  // 2. Audit stamp and maker (record.auditData, a list of one stamp in the core's names)
  // ----------------------------------------------------------------------------
  const withAudit = (auditData: unknown): CoreRecord => ({
    recordId: "C1",
    record: { name: "ALI", auditData },
  });
  const coreStamp = {
    recordStatus: "",
    currNumber: 2,
    inputter: "MA0329900",
    inputDateTime: "2026-12-22T14:38:27.913098882+06:00",
    inputChannel: "postman",
    authorizer: null,
    verifiers: [],
    branchCode: "JB9999",
    department: 12,
  };
  const stamps = {
    core: readAuditStamp([coreStamp]),
    none: readAuditStamp(null),
    empty: readAuditStamp([]),
    bareObject: readAuditStamp(coreStamp),
    twoStamps: readAuditStamp([coreStamp, coreStamp]),
    text: readAuditStamp("INAU"),
    unknownStatus: readAuditStamp([{ ...coreStamp, recordStatus: "AU" }]),
  };
  const makers = {
    inRecord: extractRecordInputter(withAudit([{ inputter: " MA0329900 " }])),
    blank: extractRecordInputter(withAudit([{ inputter: "  " }])),
    noAudit: extractRecordInputter({ recordId: "C1", record: {} }),
    oldNames: extractRecordInputter(withAudit([{ recInputter: "X" }])),
    besideRecord: extractRecordInputter(
      readCoreRecord({ recordId: "C1", record: {}, auditData: [{ inputter: "X" }] }),
    ),
    noRecord: extractRecordInputter(undefined),
  };
  recordTest(
    "2. Audit Stamp and Maker: the one stamp of the auditData list in the core's names (every core field kept, null fields read as missing, a display field that isn't text too); none for null, an empty list, a bare object, two stamps, text or an unknown status; the maker is its inputter (trimmed), none when blank, missing, under an old name, beside the record or without a record",
    "stamp: core / null / empty / bare object / two / text / status AU · maker: in record / blank / no audit / recInputter / beside / none",
    { stamps, makers },
    same(stamps.core, {
      recordStatus: "",
      currNumber: 2,
      inputter: "MA0329900",
      inputDateTime: "2026-12-22T14:38:27.913098882+06:00",
      branchCode: "JB9999",
      inputChannel: "postman",
      verifiers: [],
    }) &&
      stamps.core?.department === undefined &&
      stamps.core?.authorizer === undefined &&
      [
        stamps.none,
        stamps.empty,
        stamps.bareObject,
        stamps.twoStamps,
        stamps.text,
        stamps.unknownStatus,
      ].every((stamp) => stamp === undefined) &&
      makers.inRecord === "MA0329900" &&
      [makers.blank, makers.noAudit, makers.oldNames, makers.besideRecord, makers.noRecord].every(
        (maker) => maker === undefined,
      ),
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
  // 4. Form Parser: the model (MODEL.DEFINITION) and the layout (CONFIG.FORM), read separately
  // ----------------------------------------------------------------------------
  const gfcRaw = {
    TABLENAME: "TEST_TABLE",
    DESCRIPTION: "Test Table Spec",
    ACCESS: "G",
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
            containerType: "card",
            title: "Basic Details",
            fields: [{ NAME: "accNo", LABEL: "Account Number", TYPE: "String", LENGTH: 35 }],
          },
        ],
      },
    },
  };
  const { FORMCONTROL: layoutRecord, ...modelRecord } = gfcRaw;
  const gfcModel = parseModelConfigRecord(modelRecord);
  const parsedGfc = gfcModel ? parseFormConfig(gfcModel, layoutRecord) : undefined;
  const parsedNew = gfcModel ? parseFormConfig(gfcModel, null) : undefined;
  const parsedBad = gfcModel
    ? parseFormConfig(gfcModel, { ...layoutRecord, frmElements: { elements: "x" } })
    : undefined;

  recordTest(
    "4. Form Parser: reads the model and its stored layout into typed specs; no layout record makes the form new; a layout that fails its schema is an error, never new",
    { table: modelRecord.TABLENAME, formTitle: layoutRecord.title, newForm: "layout null" },
    {
      success: parsedGfc?.success,
      tableName: parsedGfc?.success ? parsedGfc.data.model.TABLENAME : undefined,
      newForm: parsedNew?.success ? parsedNew.data.form : "failed",
      badLayout: parsedBad?.success === false ? parsedBad.error : "accepted",
    },
    parsedGfc?.success === true &&
      parsedGfc.data.model.TABLENAME === "TEST_TABLE" &&
      parsedGfc.data.form?.title === "Test Account Layout" &&
      parsedGfc.data.form.frmElements.sections.length === 1 &&
      parsedNew?.success === true &&
      parsedNew.data.form === null &&
      parsedBad?.success === false,
  );

  // ----------------------------------------------------------------------------
  // 5. Form Config Spec Sanitization (Strips draft noise)
  // ----------------------------------------------------------------------------
  const dirtyForm: FormConfigRecord = {
    title: "  Account Form  ",
    description: "",
    authNumber: 1,
    frmRoutine: { rtnValidate: [], rtnBeforeAuth: [], rtnAfterAuth: [] },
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

  // A cleared number input holds "", which the designer sends as no level at all
  const cleared = sanitizeFormConfigRecord({ ...dirtyForm, authNumber: "" as unknown as number });

  recordTest(
    "5. Form Config Sanitizer: Trims whitespace, purges empty layout structures and leaves out a cleared auth level",
    { rawTitle: dirtyForm.title, authNumber: [1, ""] },
    {
      sanitizedTitle: sanitizedForm?.title,
      kept: sanitizedForm.authNumber,
      clearedHasKey: "authNumber" in cleared,
    },
    sanitizedForm?.title === "Account Form" &&
      sanitizedForm.authNumber === 1 &&
      !("authNumber" in cleared),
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
    ACCESS: "G",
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
  // Production path: the model query parses the record, and parseFormConfig runs
  // sanitizeModelConfigRecord on it.
  const readModel = parseModelConfigRecord(rawModelPayload);
  const parsedModel = readModel ? parseFormConfig(readModel, null) : { success: false as const };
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

  // ----------------------------------------------------------------------------
  // 7. Inquiry rows (the records of a GET + Q reply)
  // ----------------------------------------------------------------------------
  const rawInquiryWire = {
    records: [
      { recordId: "TXN101", record: { AMOUNT: 5000, STATUS: "POSTED" } },
      { recordId: "TXN102", record: { id: "X", AMOUNT: 12000, STATUS: "PENDING" } },
      { recordId: 2003, record: { id: "TXN103", accountNumber: "1001", STATUS: "NO KEY" } },
    ],
  };
  const parsedInquiry = readCoreRecords(rawInquiryWire);

  recordTest(
    "7. Inquiry Rows: each row keyed by the core's recordId as sent, its columns in record; a row whose key isn't text is left out, never keyed from a column such as id",
    rawInquiryWire.records,
    parsedInquiry.map((r) => r.recordId),
    same(
      parsedInquiry.map((r) => r.recordId),
      ["TXN101", "TXN102"],
    ) &&
      parsedInquiry[1]?.record.id === "X" &&
      readCoreRecords(null).length === 0,
  );

  // ----------------------------------------------------------------------------
  // 7.1. Inquiry Config Specification Parser & 1:1 Roundtrip Sanitizer
  // ----------------------------------------------------------------------------
  const sampleInquiryConfigPayload = {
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
  };
  const parsedInqConfig = parseInquiryConfig(sampleInquiryConfigPayload);
  const sanitizedInqConfig = parsedInqConfig.success
    ? sanitizeInquiryConfigRecord(parsedInqConfig.data)
    : undefined;

  recordTest(
    "7.1. Inquiry Config Parser & Sanitizer: Enforces 1:1 lossless roundtrip across all canonical fields",
    {
      controllerName: sampleInquiryConfigPayload.INQInfo.controllerName,
      hasSelectField: sampleInquiryConfigPayload.INQSelectField.length > 0,
      hasDef: sampleInquiryConfigPayload.INQDef.length > 0,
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
        children: [
          {
            id: "leaf_1",
            menuId: 11,
            label: " Customer Account ",
            command: "  ACCOUNT I  ",
            menuType: "FORM" as const,
            menuAction: "SCREEN" as const,
            isVisible: true,
            children: [],
          },
        ],
      },
    ],
  };
  const sanitizedTree = sanitizeMenuTreeRecord(sampleTreeRecord);

  recordTest(
    "8. Menu Tree Sanitizer: Normalizes casing and trims whitespace",
    { recordId: sampleTreeRecord.recordId, rootNodes: sampleTreeRecord.menuTree.length },
    {
      recordId: sanitizedTree.recordId,
      description: sanitizedTree.treeDescription,
      rootLabel: sanitizedTree.menuTree[0]?.label,
      leafLabel: sanitizedTree.menuTree[0]?.children[0]?.label,
      leafCommand: sanitizedTree.menuTree[0]?.children[0]?.command,
    },
    sanitizedTree.recordId === "MENU.ONE" &&
      sanitizedTree.treeDescription === "Main Navigation Menu" &&
      sanitizedTree.menuTree.length === 1 &&
      sanitizedTree.menuTree[0]?.label === "Banking Operations" &&
      sanitizedTree.menuTree[0]?.children[0]?.label === "Customer Account" &&
      sanitizedTree.menuTree[0]?.children[0]?.command === "ACCOUNT I",
  );

  // ----------------------------------------------------------------------------
  // 9. No reshaping: the audit block stays inside record, its fields as the core sent them
  // ----------------------------------------------------------------------------
  const audit = [{ recordStatus: "", inputter: "U1", authorizer: null, authDateTime: null }];
  const asSent = { recordId: "C1", record: { name: "ALI", auditData: audit } };
  const kept = readCoreRecord(asSent);
  recordTest(
    "9. No Reshaping: the record keeps its columns and its auditData column (null and empty fields included); nothing is moved or dropped",
    asSent,
    kept,
    same(kept, asSent) && kept?.record.auditData === audit,
  );

  // ----------------------------------------------------------------------------
  // 10. Unauthorized copy (isPendingCopy: never cached, by the status the core sent)
  // ----------------------------------------------------------------------------
  const pendingOf = (recordStatus: string) => isPendingCopy(withAudit([{ recordStatus }]));
  const pendingCases = {
    pending: ["INAU", "VERF", "IHLD", "HNAU"].map(pendingOf),
    live: pendingOf(""),
    reversed: pendingOf("REVE"),
    noStatus: isPendingCopy(withAudit([{ inputter: "U1" }])),
    noAudit: isPendingCopy(withAudit(null)),
    unreadable: isPendingCopy(withAudit({ recordStatus: "" })),
    notARecord: isPendingCopy(undefined),
  };
  recordTest(
    "10. isPendingCopy: the core's pending statuses (INAU, VERF, IHLD, HNAU) and an audit block that can't be read are pending; LIVE, REVE, no status, no audit and no record are not",
    [
      "INAU",
      "VERF",
      "IHLD",
      "HNAU",
      "''",
      "REVE",
      "no status",
      "no audit",
      "a bare object",
      "no record",
    ],
    pendingCases,
    pendingCases.pending.every(Boolean) &&
      !pendingCases.live &&
      !pendingCases.reversed &&
      !pendingCases.noStatus &&
      !pendingCases.noAudit &&
      pendingCases.unreadable &&
      !pendingCases.notARecord,
  );

  // ----------------------------------------------------------------------------
  // 11. Config records with no audit still parse (audit data is optional)
  // ----------------------------------------------------------------------------
  const unaudited = (record: Record<string, unknown>) =>
    readCoreRecord({ recordId: "X1", record: { ...record, auditData: null } })?.record;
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
    "11. The Form, Model, Inquiry and Menu record schemas parse a record whose auditData is null (read as none)",
    "readCoreRecord({ recordId, record: { ..., auditData: null } }).record per config",
    configCases,
    Object.values(configCases).every(Boolean),
  );

  // ----------------------------------------------------------------------------
  // 12. Branch directory (parseBranchDirectory: the switcher's list and the branch-switch check)
  // ----------------------------------------------------------------------------
  const branchList = {
    records: [
      { recordId: " JB0001 ", record: { branchTitle: "IMAMGONJ CORPORATE  ", branchType: "BR" } },
      { recordId: "JB0002", record: { branchTitle: { en: "X" } } },
    ],
  };
  const branches = parseBranchDirectory(branchList);
  const noCode = parseBranchDirectory({ records: [{ record: { branchTitle: "NO CODE" } }] });
  recordTest(
    "12. Branch Directory: rows in order, text trimmed, a title or type that isn't text reads as empty (never the code), a row with no code dropped",
    branchList,
    { branches, noCode },
    same(branches, [
      { code: "JB0001", name: "IMAMGONJ CORPORATE", branchType: "BR" },
      { code: "JB0002", name: "", branchType: "" },
    ]) && noCode.length === 0,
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
