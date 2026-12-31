/**
 * Automated Verification Suite for CBS Domain Schemas (@/lib/data-schemas)
 *
 * Compact, Deterministic & Transparent: Tests a single focused example of EVERY
 * schema capability exposed by `@/lib/data-schemas` with explicit Input and Output visualization:
 * 1. Authentication Schemas (login credentials and password complexity)
 * 2. User Session & Roles (banking operator profile and access level)
 * 3. Form and Model Metadata Specifications (form / model record and save schemas)
 * 4. Navigation Menu Hierarchy Schema (menuTreeRecordSchema)
 * 5. REST core contract (coreReplySchema, coreLoginDataSchema) and screen modes in URLs and tabs
 * 6. The core's response codes (CoreStatus, coreOutcome)
 *
 * Usage:
 *   pnpm tsx scripts/verify/verify-data-schemas.ts
 */

import {
  buildCoreReply,
  type CoreReply,
  cbsWirePayloadSchema,
  changePasswordSchema,
  coreLoginDataSchema,
  coreRecordSchema,
  coreReplySchema,
  currentUserSchema,
  describeReply,
  dockTabPayloadSchema,
  formConfigRecordSchema,
  formConfigSaveSchema,
  formElementSchema,
  inquiryConfigRecordSchema,
  inquiryConfigSaveSchema,
  inquiryRunDataSchema,
  isNewIdOffered,
  isRecordMissing,
  isReplyDone,
  isWidgetCompatibleWithType,
  loginSchema,
  type ModelConfigRecord,
  menuTreeRecordSchema,
  modelConfigRecordSchema,
  modelConfigSaveSchema,
  popupSearchParamsSchema,
  savedModelIssues,
} from "@/lib/data-schemas";
import {
  CBS_REQUEST_PAIRS,
  CbsControlTable,
  CoreOutcome,
  CoreStatus,
  CoreStatusCategory,
  coreOutcome,
  coreStatusOf,
  isCbsMutationRequest,
} from "@/types";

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
  console.log("       CBS DOMAIN SCHEMAS VERIFICATION (@/lib/data-schemas)                     ");
  console.log("================================================================================");

  // 1. Operator Login Credentials Contract
  const validLogin = { username: "ZZ028459", password: "SecretPassword123" };
  const loginResult = loginSchema.safeParse(validLogin);
  recordTest(
    "1. Auth Schema: Validates compliant operator credentials against loginSchema",
    { username: validLogin.username, password: "***" },
    { success: loginResult.success },
    loginResult.success === true,
  );

  // 2. Password Complexity Enforcement
  const weakPassword = {
    oldPassword: "old",
    newPassword: "short", // Fails minimum length
    confirmPassword: "short",
  };
  const passResult = changePasswordSchema.safeParse(weakPassword);
  recordTest(
    "2. Auth Schema: Rejects weak passwords failing minimum length or character rules",
    { newPassword: weakPassword.newPassword },
    {
      success: passResult.success,
      issueCount: !passResult.success ? passResult.error.issues.length : 0,
    },
    passResult.success === false,
  );

  // 3. User Session Profile Contract
  const sampleUser = {
    userId: "ZZ0284590",
    fullName: "MD. HADIUZZAMAN BAPPY",
    userRole: ["MAKER"],
    accessibility: ["R", "I", "D", "A", "S", "H", "L"],
    branchCode: "JB9999",
    branchName: "Head Office",
    txnDate: "2026-11-02",
    commandLine: true,
    initLogin: false,
  };
  const userResult = currentUserSchema.safeParse(sampleUser);
  recordTest(
    "3. Common Schema: Validates complete banking operator session profile",
    { userId: sampleUser.userId, roles: sampleUser.userRole },
    { success: userResult.success },
    userResult.success === true,
  );

  // 4. Physical Model Configuration Schema Contract
  const sampleModel = {
    TABLENAME: "TEST_TABLE",
    DESCRIPTION: "Test Table Specification",
    ACCESS: "G",
    SERVICEPATH: "common.v1.TestService",
    PROPERTIES: [
      {
        NAME: "recordId",
        TYPE: "String",
        LENGTH: 35,
        REQUIRED: true,
        WIDTH: 120,
      },
      {
        NAME: "isActive",
        TYPE: "Boolean",
        LENGTH: 1,
        REQUIRED: false,
        WIDTH: 120,
      },
      {
        NAME: "auditInfo",
        TYPE: "Object",
        STRUCTURE: "S",
        LENGTH: 0,
        PROP: [
          {
            NAME: "createdBy",
            TYPE: "String",
            LENGTH: 50,
            REQUIRED: true,
          },
        ],
      },
    ],
  };
  const modelSchemaResult = modelConfigRecordSchema.safeParse(sampleModel);
  recordTest(
    "4. Model Schema: Validates physical database table metadata and column properties",
    { tableName: sampleModel.TABLENAME, propertiesCount: sampleModel.PROPERTIES.length },
    { conforms: modelSchemaResult.success },
    modelSchemaResult.success === true,
  );

  // 4b. Save rules (PUT save): stricter than reads, so stored models still load
  const saveIssues = modelConfigSaveSchema
    .safeParse({
      ...sampleModel,
      TABLENAME: "test table",
      AUTHLEVEL: 10,
      PROPERTIES: [{ NAME: "amount", TYPE: "Number", LENGTH: 0 }],
      IDDEF: {
        IDPREFIX: "TT",
        SEQUENCELENGTH: "abc",
        SEQUENCERESET: false,
        SEQRESETPERIOD: "",
        IDPATTERN: "",
      },
    })
    .error?.issues.map((i) => i.path.join("."));
  const expectedSaveIssues = [
    "TABLENAME",
    "SERVICEPATH",
    "AUTHLEVEL",
    "IDDEF.SEQUENCELENGTH",
    "PROPERTIES.0.LENGTH",
  ];
  const cleanSave = modelConfigSaveSchema.safeParse({ ...sampleModel, SERVICEPATH: "finxurm" });
  const emptySave = modelConfigSaveSchema.safeParse({
    ...sampleModel,
    SERVICEPATH: "default",
    PROPERTIES: [],
  });
  // The table type is G or B on every read, so a hold can't park another value either
  const accessRead = modelConfigRecordSchema
    .safeParse({ ...sampleModel, ACCESS: "Global" })
    .error?.issues.map((i) => i.path.join("."));
  recordTest(
    "4b. Model Save Schema: uppercase table, service name, auth level 0-9, numeric sequence, positive length, ≥1 property; the read schema takes only G or B",
    { readSampleService: sampleModel.SERVICEPATH, readAccess: "Global" },
    { saveIssues, cleanSave: cleanSave.success, emptySave: emptySave.success, accessRead },
    JSON.stringify(saveIssues) === JSON.stringify(expectedSaveIssues) &&
      cleanSave.success &&
      !emptySave.success &&
      JSON.stringify(accessRead) === JSON.stringify(["ACCESS"]),
  );

  // 4c. Property rules are save rules; reads and drafts stay lenient. MODELNAME on Number is valid
  // (String / Number is a designer-UI limit, not a save rule)
  const propertyRuleModel = {
    ...sampleModel,
    ACCESS: "G",
    SERVICEPATH: "default",
    PROPERTIES: [
      { SN: "1", NAME: "branchCode", TYPE: "Number", LENGTH: 4, MODELNAME: "BRANCH" },
      { SN: "2", NAME: "branchCode", TYPE: "String", LENGTH: 10 },
      {
        SN: "3",
        NAME: "items",
        TYPE: "Object",
        LENGTH: 0,
        PROP: [
          { SN: "3_1", NAME: "code", TYPE: "String", LENGTH: 5, MODELNAME: "BAD NAME" },
          { SN: "3_2", NAME: "code", TYPE: "Object", LENGTH: 0 },
          {
            SN: "3_3",
            NAME: "rates",
            TYPE: "Object",
            STRUCTURE: "M",
            LENGTH: 0,
            PROP: [
              { SN: "3_3_1", NAME: "rate", TYPE: "Number", LENGTH: 5 },
              { SN: "3_3_2", NAME: "RATE", TYPE: "Number", LENGTH: 5 },
            ],
          },
        ],
      },
      {
        SN: "4",
        NAME: "remarks",
        TYPE: "String",
        LENGTH: 20,
        PROP: [{ SN: "4_1", NAME: "line", TYPE: "String", LENGTH: 5 }],
      },
    ],
  };
  const propertyReadOk = modelConfigRecordSchema.safeParse(propertyRuleModel).success;
  const propertySaveIssues = modelConfigSaveSchema
    .safeParse(propertyRuleModel)
    .error?.issues.map((i) => i.path.join("."));
  const expectedPropertyIssues = [
    "PROPERTIES.1.NAME",
    "PROPERTIES.2.PROP.0.MODELNAME",
    "PROPERTIES.2.PROP.1.NAME",
    "PROPERTIES.2.PROP.2.PROP.1.NAME",
    "PROPERTIES.3.PROP",
  ];
  const arrayType = modelConfigRecordSchema.safeParse({
    ...propertyRuleModel,
    PROPERTIES: [{ SN: "1", NAME: "items", TYPE: "Array", LENGTH: 0, PROP: [] }],
  }).success;
  recordTest(
    "4c. Model property rules: unique names at any depth, MODELNAME format, only an Object may have sub-properties, and it may have none; reads stay lenient but don't know the type Array; Number may reference a model",
    {
      properties: [
        "branchCode (Number → BRANCH)",
        "branchCode",
        "items[code, code(Object, no PROP), rates[rate, RATE]]",
        "remarks(String)[line]",
      ],
    },
    { propertyReadOk, arrayType, propertySaveIssues },
    propertyReadOk &&
      !arrayType &&
      JSON.stringify(propertySaveIssues) === JSON.stringify(expectedPropertyIssues),
  );

  // 4d. Saved-model rules: a save can't break the stored table (the screen and /api/proxy both run them)
  const savedModel = {
    ...sampleModel,
    TABLENAME: "BRANCH",
    PREFIX: "SC",
    PROPERTIES: [
      { SN: "1", NAME: "code", TYPE: "String", STRUCTURE: "S", LENGTH: 10, REQUIRED: false },
      {
        SN: "2",
        NAME: "lines",
        TYPE: "Object",
        LENGTH: 0,
        PROP: [{ SN: "2_1", NAME: "txt", TYPE: "String", LENGTH: 20, REQUIRED: false }],
      },
      { SN: "3", NAME: "flag", TYPE: "Boolean", LENGTH: 1, REQUIRED: false },
    ],
  } as unknown as ModelConfigRecord;
  const withChanges = (change: (m: ModelConfigRecord) => void) => {
    const next = structuredClone(savedModel);
    change(next);
    return savedModelIssues(next, savedModel).map((i) => i.path.join("."));
  };
  const savedCases = {
    unchanged: withChanges(() => {}),
    grownAndAdded: withChanges((m) => {
      m.PROPERTIES[0].LENGTH = 40;
      m.PROPERTIES.push({
        SN: "4",
        NAME: "extra",
        TYPE: "Number",
        LENGTH: 5,
        REQUIRED: true,
      } as never);
    }),
    broken: withChanges((m) => {
      m.TABLENAME = "OTHER";
      m.PROPERTIES[0].LENGTH = 5;
      m.PROPERTIES[0].REQUIRED = true;
      const [txt] = m.PROPERTIES[1].PROP ?? [];
      m.PROPERTIES[1].PROP = [{ ...txt, TYPE: "Number" }];
      m.PROPERTIES.splice(2, 1);
    }),
  };
  const expectedBroken = [
    "TABLENAME",
    "PROPERTIES.0.LENGTH",
    "PROPERTIES.0.REQUIRED",
    "PROPERTIES.1.PROP.0.TYPE",
    "PROPERTIES",
  ];
  const { verifySavedModel } = await import("../../src/app/api/_lib/record-guards");
  // The guard's reads, to check it loads the live model as GET / S on the model table
  const guardReads: string[] = [];
  const modelSave = (data: unknown, live: CoreReply, recordFunction = "U") =>
    verifySavedModel(
      {
        context: {
          servicePath: "default",
          requestType: "PUT",
          controlName: CbsControlTable.MODEL_DEFINITION,
          branchCode: "001",
          recordFunction,
          authLevel: 1,
          userId: "DESIGNER",
          channel: "verify",
          ip: "127.0.0.1",
          dateTime: "2026-12-17T10:00:00+06:00",
        },
        data: { recordId: "BRANCH", record: data as Record<string, unknown> },
      },
      async ({ context }) => {
        guardReads.push(`${context.requestType}/${context.recordFunction}/${context.controlName}`);
        return live;
      },
    );
  const stored = (record: unknown) => ({ recordId: "BRANCH", record });
  const liveOk = buildCoreReply(CoreStatus.TWOZ0, { data: stored(savedModel) });
  const liveMissing = buildCoreReply(CoreStatus.FOURZ13, { message: "Record not found" });
  const liveDown = buildCoreReply(CoreStatus.FIVEZ3, { message: "down" });
  const shrunk = structuredClone(savedModel);
  shrunk.PROPERTIES[0].LENGTH = 5;
  const proxyCases = {
    unchanged: (await modelSave(savedModel, liveOk))?.status.name ?? "allowed",
    shrunk: (await modelSave(shrunk, liveOk))?.status.name,
    newModel: (await modelSave(shrunk, liveMissing))?.status.name ?? "allowed",
    coreDown: (await modelSave(savedModel, liveDown))?.status.name,
    newRecord: (await modelSave(shrunk, liveOk, "N"))?.status.name,
    hold: (await modelSave(shrunk, liveOk, "H"))?.status.name ?? "not checked",
    storedInvalid: (
      await modelSave(savedModel, { ...liveOk, data: stored({ ...savedModel, ACCESS: "X" }) })
    )?.status.name,
    emptyReply: (await modelSave(shrunk, { ...liveOk, data: undefined }))?.status.name ?? "allowed",
    notARecord: (await modelSave(savedModel, { ...liveOk, data: savedModel }))?.status.name,
  };
  recordTest(
    "4d. Saved-model rules: table, prefix and saved columns stay (type, length only grows, no new required, no removal); the proxy refuses a breaking PUT save (U, N or M) with FOURZ37, and any save it can't check (core down: the core's code; a stored model that fails its schema, or data that isn't a record: FIVEZ0), reading the live model with GET + S; a missing record (413) or an empty reply is a new model; a hold (H) is not checked",
    { saved: "BRANCH: code(String 10), lines[txt], flag" },
    { ...savedCases, proxyCases, guardReads: [...new Set(guardReads)] },
    savedCases.unchanged.length === 0 &&
      savedCases.grownAndAdded.length === 0 &&
      JSON.stringify(savedCases.broken) === JSON.stringify(expectedBroken) &&
      proxyCases.unchanged === "allowed" &&
      proxyCases.shrunk === CoreStatus.FOURZ37.name &&
      proxyCases.newModel === "allowed" &&
      proxyCases.coreDown === CoreStatus.FIVEZ3.name &&
      proxyCases.newRecord === CoreStatus.FOURZ37.name &&
      proxyCases.hold === "not checked" &&
      proxyCases.storedInvalid === CoreStatus.FIVEZ0.name &&
      proxyCases.emptyReply === "allowed" &&
      proxyCases.notARecord === CoreStatus.FIVEZ0.name &&
      guardReads.every((read) => read === `GET/S/${CbsControlTable.MODEL_DEFINITION}`),
  );

  // 4e. ASSOCIATES goes to the core as read: the save schema's output is what the proxy forwards
  const withAssociates = (ASSOCIATES: unknown) => {
    const model = { ...sampleModel, SERVICEPATH: "default", ASSOCIATES };
    const read = modelConfigRecordSchema.safeParse(model);
    const save = modelConfigSaveSchema.safeParse(model);
    return { read: read.data?.ASSOCIATES ?? "refused", save: save.data?.ASSOCIATES ?? "refused" };
  };
  const coreShape = { UNA: "UNA", HIS: "HIS", DEL: "DEL" };
  const associatesCases = {
    coreShape: withAssociates(coreShape),
    unticked: withAssociates({ UNA: "UNA" }),
    list: withAssociates([coreShape]),
    trueValue: withAssociates({ UNA: true }),
    falseValue: withAssociates({ UNA: "UNA", DEL: false }),
  };
  recordTest(
    "4e. Model ASSOCIATES: the core's object shape passes unchanged, with or without every copy; a list, and true or false, which the core would skip, are refused",
    { shapes: ["{ UNA: 'UNA', … }", "[{ UNA: 'UNA', … }]", "{ UNA: true }", "{ DEL: false }"] },
    associatesCases,
    JSON.stringify(associatesCases) ===
      JSON.stringify({
        coreShape: { read: coreShape, save: coreShape },
        unticked: { read: { UNA: "UNA" }, save: { UNA: "UNA" } },
        list: { read: "refused", save: "refused" },
        trueValue: { read: "refused", save: "refused" },
        falseValue: { read: "refused", save: "refused" },
      }),
  );

  // 5. Versioned Form Presentation Specification Contract
  const sampleForm = {
    title: "Test Form",
    version: "1.0.0",
    frmElements: {
      elements: [
        {
          id: "sec_main",
          containerType: "card",
          title: "Main Section",
          type: "standard",
          zone: "standard",
          fields: [
            {
              NAME: "recordId",
              LABEL: "Record ID",
              TYPE: "String",
              LENGTH: 35,
              WIDTH: "md",
              WIDGET: "text",
              REQUIRED: true,
            },
          ],
        },
      ],
    },
  };
  const formSchemaResult = formConfigRecordSchema.safeParse(sampleForm);
  recordTest(
    "5. Form Schema: Validates screen presentation layout, sections, and fields",
    { title: sampleForm.title, sectionsCount: sampleForm.frmElements.elements.length },
    { conforms: formSchemaResult.success },
    formSchemaResult.success === true,
  );

  // 5b. Form save rules (PUT) and layout flags left unset on read
  const mainField = sampleForm.frmElements.elements[0].fields[0];
  const badFormIssues = formConfigSaveSchema
    .safeParse({
      ...sampleForm,
      frmElements: {
        elements: [
          sampleForm.frmElements.elements[0],
          {
            id: "sec_main",
            containerType: "card",
            title: "Second",
            fields: [
              {
                ...mainField,
                NAME: "status",
                WIDGET: "radio-group",
                VISIBLE_WHEN: { field: "missingField", operator: "eq", value: "X" },
                CASCADE: [{ when: "A", set: { ghostField: 1 } }],
                DATE_CONFIG: { minDateOffset: 5, maxDateOffset: 1 },
                VALIDATION: { min: 9, max: 1, matches: "([A-Z" },
              },
            ],
          },
        ],
      },
    })
    .error?.issues.map((i) => i.path.join("."));
  const expectedFormIssues = [
    "frmElements.sections.1.id",
    "frmElements.sections.1.fields.0.VISIBLE_WHEN.field",
    "frmElements.sections.1.fields.0.CASCADE.0.set",
    "frmElements.sections.1.fields.0.DATE_CONFIG.minDateOffset",
    "frmElements.sections.1.fields.0.PARAMETER",
    "frmElements.sections.1.fields.0.VALIDATION.min",
    "frmElements.sections.1.fields.0.VALIDATION.matches",
  ];
  const cleanFormSave = formConfigSaveSchema.safeParse(sampleForm);
  const ghostConfig = formConfigRecordSchema.parse({
    ...sampleForm,
    frmElements: {
      elements: [{ ...sampleForm.frmElements.elements[0], containerConfig: { variant: "ghost" } }],
    },
  }).frmElements.sections[0].containerConfig;
  recordTest(
    "5b. Form Save Schema: unique section ids, known condition and cascade targets, date range order, options, min ≤ max, valid regex; ghost keeps its preset",
    { sections: 2, ghost: { variant: "ghost" } },
    { badFormIssues, cleanFormSave: cleanFormSave.success, ghostConfig },
    JSON.stringify(badFormIssues) === JSON.stringify(expectedFormIssues) &&
      cleanFormSave.success &&
      JSON.stringify(ghostConfig) === JSON.stringify({ variant: "ghost" }),
  );

  // 5b2. A form's level: an empty one saves as none, so it never lowers a stricter model unasked
  const savedLevel = (authNumber?: unknown) => {
    const parsed = formConfigSaveSchema.safeParse({ ...sampleForm, authNumber });
    return parsed.success
      ? (parsed.data.authNumber ?? "none")
      : parsed.error.issues.map((i) => i.path.join(".")).join();
  };
  const formLevels = [undefined, "", null, 1, 5, 0, 6, 1.5].map(savedLevel);
  recordTest(
    "5b2. Form level on save: missing or cleared stays none (the model's level applies), 1 to 5 is kept, anything else is refused",
    [undefined, "", null, 1, 5, 0, 6, 1.5].map(String),
    formLevels,
    JSON.stringify(formLevels) ===
      JSON.stringify(["none", "none", "none", 1, 5, "authNumber", "authNumber", "authNumber"]),
  );

  // 5c. Untitled cards save, tabs need a title, a cleared date offset is unset, a text offset fails
  const untitledCard = formConfigSaveSchema.safeParse({
    ...sampleForm,
    frmElements: { elements: [{ ...sampleForm.frmElements.elements[0], title: "" }] },
  });
  const untitledTabIssues = formConfigSaveSchema
    .safeParse({
      ...sampleForm,
      frmElements: {
        elements: [{ ...sampleForm.frmElements.elements[0], title: "", containerType: "tab" }],
      },
    })
    .error?.issues.map((i) => i.path.join("."));
  const formWithOffsets = (DATE_CONFIG: Record<string, unknown>) =>
    formConfigRecordSchema.safeParse({
      ...sampleForm,
      frmElements: {
        elements: [
          { ...sampleForm.frmElements.elements[0], fields: [{ ...mainField, DATE_CONFIG }] },
        ],
      },
    });
  const dateConfig = formWithOffsets({ minDateOffset: "", maxDateOffset: -3 }).data?.frmElements
    .sections[0].fields[0].DATE_CONFIG;
  const textOffsetRefused = !formWithOffsets({ maxDateOffset: "-3" }).success;
  recordTest(
    "5c. Form Save Schema: untitled card saves, untitled tab is rejected; a cleared date offset is unset, a text offset is refused",
    { card: "untitled", tab: "untitled", offsets: { min: "", max: -3, text: "-3" } },
    { untitledCard: untitledCard.success, untitledTabIssues, dateConfig, textOffsetRefused },
    untitledCard.success &&
      JSON.stringify(untitledTabIssues) === JSON.stringify(["frmElements.sections.0.title"]) &&
      dateConfig?.minDateOffset === undefined &&
      dateConfig?.maxDateOffset === -3 &&
      textOffsetRefused,
  );

  // 5d. Object groups: inner fields meet the same save rules, unique within their group
  const objectGroupIssues = formConfigSaveSchema
    .safeParse({
      ...sampleForm,
      frmElements: {
        elements: [
          {
            ...sampleForm.frmElements.elements[0],
            fields: [
              mainField,
              {
                ...mainField,
                SN: "9",
                NAME: "address",
                LABEL: "Address",
                TYPE: "Object",
                PROP: [
                  { ...mainField, SN: "9_1", NAME: "city", LABEL: "" },
                  { ...mainField, SN: "9_2", NAME: "city", LABEL: "City Again" },
                  {
                    ...mainField,
                    SN: "9_3",
                    NAME: "zip",
                    LABEL: "Zip",
                    VALIDATION: { matches: "([0-9" },
                    CASCADE: [{ when: "X", set: { ghostField: 1 } }],
                  },
                ],
              },
              {
                ...mainField,
                SN: "10",
                NAME: "emptyGroup",
                LABEL: "Empty",
                TYPE: "Object",
                PROP: [],
              },
            ],
          },
        ],
      },
    })
    .error?.issues.map((i) => i.path.join("."));
  const expectedObjectGroupIssues = [
    "frmElements.sections.0.fields.1.PROP.0.LABEL",
    "frmElements.sections.0.fields.1.PROP.1.NAME",
    "frmElements.sections.0.fields.1.PROP.2.CASCADE.0.set",
    "frmElements.sections.0.fields.1.PROP.2.VALIDATION.matches",
    "frmElements.sections.0.fields.2.PROP",
  ];
  recordTest(
    "5d. Form Save Schema: object-group inner fields need a label, unique names, valid rules; a group keeps one field",
    { group: "address", inner: ["city", "city", "zip"], emptyGroup: "emptyGroup" },
    { objectGroupIssues },
    JSON.stringify(objectGroupIssues) === JSON.stringify(expectedObjectGroupIssues),
  );

  // 5e. A lookup condition the engine can't read is refused on save (the engine would show no
  // options for it); a readable one, and none, save
  const lookupForm = (condition?: string) => ({
    title: "Lookup Form",
    frmElements: {
      elements: [
        {
          id: "sec_lookup",
          containerType: "card",
          fields: [
            {
              SN: "1",
              NAME: "branchCode",
              LABEL: "Branch",
              TYPE: "String",
              STRUCTURE: "S",
              LENGTH: 4,
              WIDGET: "select",
              PARAMETER: { type: "M", modelName: "BRANCH", data: [], condition },
            },
          ],
        },
      ],
    },
  });
  const conditionIssues = (condition?: string) =>
    formConfigSaveSchema
      .safeParse(lookupForm(condition))
      .error?.issues.map((i) => i.path.join(".")) ?? [];
  const lookupConditionCases = {
    none: conditionIssues(),
    readable: conditionIssues("status == 'ACTIVE'"),
    unreadable: conditionIssues("status = ACTIVE"),
  };
  recordTest(
    "5e. Form Save Schema: an unreadable lookup condition is refused; a readable one, or none, saves",
    { conditions: ["(none)", "status == 'ACTIVE'", "status = ACTIVE"] },
    lookupConditionCases,
    lookupConditionCases.none.length === 0 &&
      lookupConditionCases.readable.length === 0 &&
      JSON.stringify(lookupConditionCases.unreadable) ===
        JSON.stringify(["frmElements.sections.0.fields.0.PARAMETER.condition"]),
  );

  // 6. Navigation Menu Hierarchy Schema Contract
  const sampleMenuTree = {
    recordId: "ADMIN",
    treeDescription: "Main Navigation Hierarchy",
    menuTree: [
      {
        id: "node_1",
        menuId: 10,
        label: "General Operations",
        isVisible: true,
        children: [
          {
            id: "node_11",
            menuId: 11,
            label: "Account Form",
            command: "ACCOUNT I",
            isVisible: true,
            children: [],
          },
        ],
      },
    ],
  };
  const menuSchemaResult = menuTreeRecordSchema.safeParse(sampleMenuTree);
  recordTest(
    "6. Menu Schema: Validates recursive tree structure and action commands",
    { rootNodesCount: sampleMenuTree.menuTree.length },
    { conforms: menuSchemaResult.success },
    menuSchemaResult.success === true,
  );

  // 7. Universal Wire & API Response Contracts: the browser sends the core's { context, data }
  const SAMPLE_KEY = "550e8400-e29b-41d4-a716-446655440000";
  const validMutationWire = {
    context: {
      idempotencyKey: SAMPLE_KEY,
      requestType: "PUT",
      controlName: "ACCOUNT",
      recordFunction: "U",
    },
    data: { recordId: "10001", record: { title: "Savings" } },
  };
  const missingKeyMutation = {
    context: { requestType: "PUT", controlName: "ACCOUNT", recordFunction: "U" },
    data: { recordId: "10001", record: { title: "Savings" } },
  };
  const readWire = {
    context: { requestType: "GET", controlName: "ACCOUNT", recordFunction: "S" },
    data: { recordId: "10001" },
  };
  const wireResult = cbsWirePayloadSchema.safeParse(validMutationWire);
  const missingKeyResult = cbsWirePayloadSchema.safeParse(missingKeyMutation);
  const readResult = cbsWirePayloadSchema.safeParse(readWire);

  recordTest(
    "7. Wire Schema: Enforces UUIDv4 idempotencyKey on mutations, optional on reads",
    { mutationWithKey: validMutationWire.context, readWithoutKey: readWire.context },
    {
      mutationWithKeyValid: wireResult.success,
      mutationMissingKeyRejected: !missingKeyResult.success,
      readWithoutKeyValid: readResult.success,
    },
    wireResult.success === true &&
      missingKeyResult.success === false &&
      readResult.success === true,
  );

  // 7b. Allowed pairs only: every pair in CBS_REQUEST_PAIRS passes; anything else, including the
  // old request types, never reaches the proxy's rights, save rules or the core
  /** The core's `data` for a record function, so only the pair decides */
  const dataFor = (recordFunction?: string): Record<string, unknown> => {
    switch (recordFunction) {
      case "L":
        return { queryData: { listMode: "IDS", idQuery: "", perPage: 10, curPage: 1 } };
      case "Q":
        return { recordId: "INQ.ONE", queryString: [] };
      case "N":
      case "U":
      case "M":
      case "H":
        return { recordId: "10001", record: {} };
      default:
        return { recordId: "10001" };
    }
  };
  const wireOf = (requestType: string, recordFunction?: string) =>
    cbsWirePayloadSchema.safeParse({
      context: {
        controlName: "ACCOUNT",
        requestType,
        recordFunction,
        idempotencyKey: isCbsMutationRequest(requestType) ? SAMPLE_KEY : undefined,
      },
      data: dataFor(recordFunction),
    }).success;
  const allowedPairs = Object.entries(CBS_REQUEST_PAIRS).flatMap(([type, functions]) =>
    functions.map((fn) => `${type} ${fn}`),
  );
  const allowedAccepted = allowedPairs.map((pair) => {
    const [type, fn] = pair.split(" ");
    return wireOf(type, fn);
  });
  const refusedPairs: Array<[string, string | undefined]> = [
    ["GET", "H"],
    ["GET", "U"],
    ["PUT", "D"],
    ["PUT", "I"],
    ["PUT", undefined],
    ["DEL", "R"],
    ["REV", "A"],
    ["GMC", "S"],
    ["SMC", "I"],
    ["INQ", "S"],
    ["GRL", "L"],
    ["XMC", "S"],
  ];
  const refusedAccepted = refusedPairs.map(([type, fn]) => wireOf(type, fn));
  const lowerGet = cbsWirePayloadSchema.safeParse({
    ...readWire,
    context: { ...readWire.context, requestType: " get ", recordFunction: " s " },
  });
  recordTest(
    "7b. Wire Schema: accepts every pair in CBS_REQUEST_PAIRS and nothing else (old request types, GET + H / U, PUT + D / I / no function, DEL + R, REV + A); both are trimmed and uppercased",
    { allowed: allowedPairs, refused: refusedPairs, normalized: "' get ' + ' s '" },
    {
      allowedAccepted,
      refusedAccepted,
      lowerGet:
        lowerGet.success &&
        `${lowerGet.data.context.requestType} ${lowerGet.data.context.recordFunction}`,
    },
    allowedPairs.length === 16 &&
      allowedAccepted.every(Boolean) &&
      refusedAccepted.every((ok) => !ok) &&
      lowerGet.success &&
      lowerGet.data.context.requestType === "GET" &&
      lowerGet.data.context.recordFunction === "S",
  );

  // 7c. `data` is the core's shape for the record function, strict; `context` names no session
  // field; IDs are trimmed and upper-cased here, once
  const wire = (context: Record<string, unknown>, data: unknown) =>
    cbsWirePayloadSchema.safeParse({ context: { controlName: "ACCOUNT", ...context }, data });
  const read = { requestType: "GET", recordFunction: "S" };
  const write = (recordFunction: string) => ({
    requestType: recordFunction === "D" ? "DEL" : recordFunction === "R" ? "REV" : "PUT",
    recordFunction,
    idempotencyKey: SAMPLE_KEY,
  });
  const normalized = wire(read, { recordId: " ac1001 " });
  const listIdQuery = wire(
    { requestType: "GET", recordFunction: "L" },
    { queryData: { listMode: "IDS", idQuery: " ac1 ", perPage: 10, curPage: 1 } },
  );
  const shapeRefused = {
    readWithRecord: wire(read, { recordId: "AC1001", record: { title: "x" } }).success,
    readNoId: wire(read, {}).success,
    readBlankId: wire(read, { recordId: "  " }).success,
    authorizeWithRecord: wire(write("A"), { recordId: "AC1001", record: { inputter: "x" } })
      .success,
    deleteWithAudit: wire(write("D"), { recordId: "AC1001", auditData: {} }).success,
    saveNoRecord: wire(write("U"), { recordId: "AC1001" }).success,
    saveFlat: wire(write("U"), { recordId: "AC1001", title: "x" }).success,
    listBadMode: wire(
      { requestType: "GET", recordFunction: "L" },
      { queryData: { listMode: "R", idQuery: "", perPage: 10, curPage: 1 } },
    ).success,
    searchNoInquiry: wire({ requestType: "GET", recordFunction: "Q" }, { queryString: [] }).success,
    sessionField: wire({ ...read, userId: "SOMEONE" }, { recordId: "AC1001" }).success,
    oldFlatShape: cbsWirePayloadSchema.safeParse({ ...readWire.context, recordId: "AC1001" })
      .success,
  };
  const newId = wire({ requestType: "GET", recordFunction: "ID" }, { recordId: "" });
  recordTest(
    "7c. Wire Schema: data is the core's shape for the record function ({ recordId } to read, authorize, delete or reverse; { recordId, record } to save; { queryData } to list; the inquiry ID and filters to search), strict; context names no session field; the ID and idQuery are trimmed and upper-cased once; a new ID may be blank",
    { normalized: " ac1001 ", refused: Object.keys(shapeRefused) },
    {
      normalized: normalized.success && normalized.data.data,
      idQuery: listIdQuery.success && listIdQuery.data.data,
      newId: newId.success,
      shapeRefused,
    },
    normalized.success &&
      normalized.data.data.recordId === "AC1001" &&
      listIdQuery.success &&
      (listIdQuery.data.data.queryData as { idQuery: string }).idQuery === "AC1" &&
      newId.success &&
      Object.values(shapeRefused).every((ok) => !ok),
  );

  // 7d. The proxy and the core decide which copy a request works on; the browser never names one
  const copyOf = (context: Record<string, unknown>, association?: string) =>
    wire({ ...context, ...(association ? { association } : {}) }, { recordId: "AC1001" }).success;
  const listCopy = (association?: string) =>
    wire(
      { requestType: "GET", recordFunction: "L", ...(association ? { association } : {}) },
      { queryData: { listMode: "IDS", idQuery: "", perPage: 10, curPage: 1 } },
    ).success;
  const copies = {
    delete: copyOf(write("D")),
    list: listCopy(),
    refused: [
      copyOf(write("D"), "LIVE"),
      copyOf(write("D"), "UNA"),
      copyOf(write("A"), "UNA"),
      copyOf(write("R"), "UNA"),
      copyOf(read, "LIVE"),
      copyOf({ requestType: "GET", recordFunction: "D" }, "UNA"),
      listCopy("LIVE"),
      listCopy("UNA"),
    ],
  };
  recordTest(
    "7d. Wire Schema: no request from the browser names a copy: not a write, a read of one record or a list",
    "DEL · L · refused: DEL LIVE / UNA, PUT A UNA, REV R UNA, GET S LIVE, GET D UNA, L LIVE / UNA",
    copies,
    copies.delete && copies.list && copies.refused.every((ok) => !ok),
  );

  // 8. Metamodel Inheritance Defense: FormElement inherits baseFieldSchema + presentation overrides
  const formElementSample = {
    SN: "1",
    NAME: "accountNumber",
    LABEL: "Account Number",
    TYPE: "String",
    STRUCTURE: "S",
    LENGTH: 16,
    REQUIRED: true,
    WIDTH: "sm",
    WIDGET: "text",
    VISIBLE_WHEN: { field: "accountType", operator: "eq", value: "SAVINGS" },
    ON_CHANGE: { target: "memo", action: "copy" },
  };
  const formElementResult = formElementSchema.safeParse(formElementSample);
  recordTest(
    "8. Metamodel Inheritance: FormElement strictly inherits baseFieldSchema with valid UI controls & conditions",
    {
      fieldName: formElementSample.NAME,
      width: formElementResult.data?.WIDTH,
      widget: formElementResult.data?.WIDGET,
    },
    { conforms: formElementResult.success },
    formElementResult.success === true,
  );

  // 9. Semantic Width & Widget Constraints Defense
  const withWidth = (WIDTH: unknown) =>
    formElementSchema.safeParse({ NAME: "branchCode", LABEL: "Branch Code", WIDTH });
  const invalidWidthResult = withWidth("invalid_width_token");
  const nullWidthResult = withWidth(null);
  const isInvalidWidthRefused = !invalidWidthResult.success;
  const isNullWidthUnset = nullWidthResult.success && nullWidthResult.data.WIDTH === undefined;
  const isWidgetAllowed = isWidgetCompatibleWithType("Number", "amount");
  const isWidgetDisallowed = !isWidgetCompatibleWithType("Number", "textarea");
  recordTest(
    "9. Schema Defense: an unknown width is refused, a null width is unset & compatibility matrix guards widgets",
    {
      invalidWidthParsed: invalidWidthResult.success,
      nullWidth: nullWidthResult.data?.WIDTH,
      numberCanBeAmount: isWidgetAllowed,
      numberCannotBeTextarea: isWidgetDisallowed,
    },
    {
      invalidWidthRefused: isInvalidWidthRefused,
      nullWidthUnset: isNullWidthUnset,
      compatibilityMatrixValid: isWidgetAllowed && isWidgetDisallowed,
    },
    isInvalidWidthRefused && isNullWidthUnset && isWidgetAllowed && isWidgetDisallowed,
  );

  // 10. Inquiry Config Specification Schema (1:1 Canonical CBS Structure)
  const sampleInquiryWire = {
    INQInfo: {
      controllerName: "ACCOUNT",
      description: "Customer Account Ledger",
      pageOrientation: "Portrait",
      perpageItem: 25,
      showSerial: true,
      showPagination: true,
      showBranchWise: true,
      inqType: "DFT",
      rptControllerName: "RPT.ACC.LEDGER",
      fixedSelection: "",
      inqServicePath: "default",
      cmdFromInternal: false,
      cmdFieldName: "",
    },
    INQSelectField: [
      {
        selectFieldName: "accountNumber",
        selectFieldDisplay: "Account No",
        selectFieldType: "text",
        selectFieldOperator: "EQ",
        selectFieldOperatorFixed: "",
        selectFieldValue: "",
        selectFieldRequired: true,
      },
    ],
    INQDef: [
      {
        fieldName: "accountNumber",
        fieldDisplay: "Account No",
        fieldType: "DC",
        fieldFunc: "",
        fieldRowCol: "1,1",
        fieldLength: "16,L",
        dataPassable: true,
      },
    ],
    INQCmds: [
      {
        cmdFor: "ACCOUNT.SEE",
        cmdButton: "View Account",
      },
    ],
  };
  const inqSchemaResult = inquiryConfigRecordSchema.safeParse(sampleInquiryWire);
  recordTest(
    "10. Inquiry Config Schema: Enforces 1:1 canonical inquiry structure across INQInfo, INQSelectField, INQDef, and INQCmds",
    {
      controller: sampleInquiryWire.INQInfo.controllerName,
      filterCount: sampleInquiryWire.INQSelectField.length,
      colCount: sampleInquiryWire.INQDef.length,
      cmdCount: sampleInquiryWire.INQCmds.length,
    },
    {
      conforms: inqSchemaResult.success,
      parsedController: inqSchemaResult.data?.INQInfo.controllerName,
      parsedShowBranchWise: inqSchemaResult.data?.INQInfo.showBranchWise,
      parsedRequired: inqSchemaResult.data?.INQSelectField[0]?.selectFieldRequired,
      parsedDataPassable: inqSchemaResult.data?.INQDef[0]?.dataPassable,
    },
    inqSchemaResult.success === true &&
      inqSchemaResult.data?.INQInfo.controllerName === "ACCOUNT" &&
      inqSchemaResult.data?.INQInfo.showBranchWise === true &&
      inqSchemaResult.data?.INQSelectField[0]?.selectFieldRequired === true &&
      inqSchemaResult.data?.INQDef[0]?.dataPassable === true,
  );

  // 10b. Inquiry save rules (PUT on INQUIRY): the read sample's "ACCOUNT.SEE" has no function
  const sampleSaveIssues = inquiryConfigSaveSchema
    .safeParse(sampleInquiryWire)
    .error?.issues.map((i) => i.path.join("."));
  const badInquiryIssues = inquiryConfigSaveSchema
    .safeParse({
      ...sampleInquiryWire,
      INQInfo: {
        ...sampleInquiryWire.INQInfo,
        perpageItem: 0,
        inqServicePath: "/api/x",
        fixedSelection: 'remarks EQ "a,b"; status XX AU',
      },
      INQSelectField: [
        {
          ...sampleInquiryWire.INQSelectField[0],
          selectFieldType: "number",
          selectFieldOperator: "CT",
        },
      ],
      INQDef: [
        sampleInquiryWire.INQDef[0],
        {
          ...sampleInquiryWire.INQDef[0],
          fieldName: "balance",
          fieldDisplay: "Balance",
          fieldRowCol: "x",
        },
      ],
      INQCmds: [{ cmdFor: "ACCOUNT S missingField", cmdButton: "View" }],
    })
    .error?.issues.map((i) => i.path.join("."));
  const expectedInquiryIssues = [
    "INQInfo.perpageItem",
    "INQInfo.inqServicePath",
    "INQInfo.fixedSelection",
    "INQSelectField.0.selectFieldOperator",
    "INQDef.1.fieldRowCol",
    "INQCmds.0.cmdFor",
  ];
  const cleanInquirySave = inquiryConfigSaveSchema.safeParse({
    ...sampleInquiryWire,
    INQCmds: [{ cmdFor: "ACCOUNT S @ID", cmdButton: "View Account" }],
  });
  // The page size is a number on the wire: text is refused, as the core would store it as text
  const textPageSize = inquiryConfigRecordSchema.safeParse({
    ...sampleInquiryWire,
    INQInfo: { ...sampleInquiryWire.INQInfo, perpageItem: "25" },
  }).success;
  recordTest(
    "10b. Inquiry Save Schema: page size (a number), service name, fixed selection, operator by type, position format (shared allowed), RIDASHL commands on columns",
    { sampleCommand: sampleInquiryWire.INQCmds[0].cmdFor },
    {
      sampleSaveIssues,
      badInquiryIssues,
      cleanInquirySave: cleanInquirySave.success,
      textPageSize,
    },
    JSON.stringify(sampleSaveIssues) === JSON.stringify(["INQCmds.0.cmdFor"]) &&
      JSON.stringify(badInquiryIssues) === JSON.stringify(expectedInquiryIssues) &&
      cleanInquirySave.success &&
      !textPageSize,
  );

  // 10c. Rules that keep a saved inquiry from widening: branch, fixed fields, locked operand, extra keys
  const widenIssues = inquiryConfigSaveSchema
    .safeParse({
      ...sampleInquiryWire,
      INQInfo: {
        ...sampleInquiryWire.INQInfo,
        fixedSelection: "branchCode EQ JB0099; accountType EQ SB; name NE O'Brien",
      },
      INQSelectField: [
        { ...sampleInquiryWire.INQSelectField[0], selectFieldOperatorFixed: "NE" },
        {
          ...sampleInquiryWire.INQSelectField[0],
          selectFieldName: "accountType",
          selectFieldDisplay: "Type",
        },
        {
          ...sampleInquiryWire.INQSelectField[0],
          selectFieldName: "branchCode",
          selectFieldDisplay: "Branch",
        },
        {
          ...sampleInquiryWire.INQSelectField[0],
          selectFieldName: "a b",
          selectFieldDisplay: "Bad",
        },
      ],
      INQCmds: [{ cmdFor: "ACCOUNT S @ID", cmdButton: "View Account" }],
    })
    .error?.issues.map((i) => i.path.join("."));
  const smuggled = inquiryConfigSaveSchema.safeParse({
    ...sampleInquiryWire,
    INQCmds: [{ cmdFor: "ACCOUNT S @ID", cmdButton: "View Account" }],
    record: { INQCmds: [{ cmdFor: "USERS I @ID", cmdButton: "Smuggled" }] },
  });
  recordTest(
    "10c. Inquiry Save Schema: no branch in a branch-wise fixed selection or filters, no filter on a fixed field, locked operand = operator, clean keys, no unknown top-level keys",
    "branch-wise inquiry with fixed branchCode, a fixed accountType filter, a branchCode filter, locked NE ≠ EQ, 'a b', a smuggled 'record'",
    widenIssues,
    JSON.stringify(widenIssues) ===
      JSON.stringify([
        "INQInfo.fixedSelection",
        "INQInfo.fixedSelection",
        "INQSelectField.0.selectFieldOperatorFixed",
        "INQSelectField.1.selectFieldName",
        "INQSelectField.2.selectFieldName",
        "INQSelectField.3.selectFieldName",
      ]) &&
      !smuggled.success &&
      smuggled.error.issues.some((i) => i.code === "unrecognized_keys"),
  );

  // 10d. INQ request data: the browser sends filter values only, in a strict shape
  const runOk = inquiryRunDataSchema.safeParse({
    recordId: " get.txns ",
    queryString: [
      { selectFieldName: " accountNumber ", selectFieldOperator: "EQ", selectFieldValue: "1001" },
    ],
  });
  const runBad = [
    { queryString: [] },
    { recordId: "INQ1", queryString: [], perPage: 1000000 },
    { recordId: "INQ1", queryString: "branchCode EQ JB0002" },
    {
      recordId: "INQ1",
      queryString: [{ selectFieldName: "a;b", selectFieldOperator: "EQ", selectFieldValue: "1" }],
    },
    {
      recordId: "INQ1",
      queryString: [{ selectFieldName: "x", selectFieldOperator: "XX", selectFieldValue: "1" }],
    },
    {
      recordId: "INQ1",
      queryString: [{ selectFieldName: "x", selectFieldOperator: "EQ", selectFieldValue: "  " }],
    },
    {
      recordId: "INQ1",
      queryString: [
        {
          selectFieldName: "x",
          selectFieldOperator: "EQ",
          selectFieldValue: "1",
          selectFieldType: "text",
        },
      ],
    },
    // No extra key, not even one named like the field
    {
      recordId: "INQ1",
      queryString: [
        {
          selectFieldName: "accountNumber",
          selectFieldOperator: "EQ",
          selectFieldValue: "1001",
          accountNumber: "1001",
        },
      ],
    },
  ].map((data) => inquiryRunDataSchema.safeParse(data).success);
  recordTest(
    "10d. INQ data is strict (the inquiry ID, trimmed and upper-cased, and filters only: no paging, no type, known operands, clean names, a value, no extra key; no inquiry ID is refused)",
    {
      ok: [" get.txns ", "accountNumber EQ 1001"],
      bad: [
        "no inquiry ID",
        "perPage",
        "string query",
        "a;b",
        "XX",
        "blank",
        "selectFieldType",
        "extra key accountNumber: 1001",
      ],
    },
    { ok: runOk.data, bad: runBad },
    runOk.success &&
      runOk.data.recordId === "GET.TXNS" &&
      runOk.data.queryString[0].selectFieldName === "accountNumber" &&
      runBad.every((passed) => !passed),
  );

  // A core record, as every one-record reply and every list or search row carries it
  const recordCases = {
    ok: coreRecordSchema.safeParse({ recordId: "C1", record: { name: "A", auditData: {} } }),
    bad: [
      { recordId: "N0001" },
      { recordId: "", record: {} },
      { recordId: "  ", record: {} },
      { recordId: 7, record: {} },
      { recordId: "C1", record: [] },
      { recordId: "C1", record: null },
    ].map((data) => coreRecordSchema.safeParse(data).success),
  };
  recordTest(
    "10e. Core record: { recordId, record } with an ID that isn't blank and a record that is an object; the ID is kept as sent",
    { ok: "C1", bad: ["no record", "empty ID", "blank ID", "number ID", "list", "null"] },
    { ok: recordCases.ok.success, bad: recordCases.bad },
    recordCases.ok.success &&
      recordCases.ok.data.recordId === "C1" &&
      recordCases.ok.data.record.name === "A" &&
      recordCases.bad.every((passed) => !passed),
  );

  // Popup URL parameters: a trust boundary. Valid values pass; a tampered value is dropped alone
  const popupOk = popupSearchParamsSchema.safeParse({
    tabId: "popup-ACCOUNT_1",
    mode: "VIEW",
    recordId: "1001",
    component: "INQUIRY_SCREEN",
    step: "RESULTS",
    page: "2",
    fn: "A",
  });
  const popupTampered = popupSearchParamsSchema.safeParse({
    mode: "DROP TABLE",
    step: "<script>",
    page: "abc",
    fn: "U",
    recordId: "1001",
  });
  recordTest(
    "Popup search params: valid values parse (page numbers coerced, fn an open function); a tampered field (fn=U too) becomes undefined, the rest survive",
    {
      valid: "mode=VIEW&step=RESULTS&page=2&fn=A",
      tampered: "mode=DROP TABLE&step=<script>&page=abc&fn=U",
    },
    { valid: popupOk.data, tampered: popupTampered.data },
    popupOk.success &&
      popupOk.data.mode === "VIEW" &&
      popupOk.data.page === 2 &&
      popupOk.data.component === "INQUIRY_SCREEN" &&
      popupOk.data.fn === "A" &&
      popupTampered.success &&
      popupTampered.data.fn === undefined &&
      popupTampered.data.mode === undefined &&
      popupTampered.data.step === undefined &&
      popupTampered.data.page === undefined &&
      popupTampered.data.recordId === "1001",
  );

  // Reading a reply: done, a missing record, and the operator's text, all by statusCode
  const done = buildCoreReply(CoreStatus.TWOZ0, { data: { recordId: "1" } });
  const readCases = {
    done: [isReplyDone(done), isReplyDone({ statusCode: 202 }), isReplyDone({ statusCode: 204 })],
    missing: {
      notFound: isRecordMissing({ statusCode: 413 }),
      newId: isRecordMissing({ statusCode: 207 }),
      doneEmpty: isRecordMissing({ statusCode: 200 }),
      doneWithData: isRecordMissing(done),
      tokenNotValid: isRecordMissing({ statusCode: 404 }),
      outage: isRecordMissing({ statusCode: 503 }),
    },
    newIdOffered: [207, 413, 200, 404, 503].filter((statusCode) => isNewIdOffered({ statusCode })),
    text: {
      message: describeReply({ message: "Record not found", errors: [{ code: "FOURZ13" }] }),
      details: describeReply({
        message: "",
        errors: [
          { code: "FOURZ0", message: "a" },
          { code: "FOURZ0" },
          { code: "FOURZ0", message: "b" },
        ],
      }),
    },
  };
  recordTest(
    "Reply reading: 200/202 are done and 204 is not; 413, 207 and a done reply without data are a missing record, 404 (token not valid) and an outage are not; only 207 permits a new record; describeReply is the message, else the errors' messages",
    ["200 + data", "202", "204", "413", "207", "200 empty", "404", "503"],
    readCases,
    JSON.stringify(readCases.done) === JSON.stringify([true, true, false]) &&
      readCases.missing.notFound &&
      readCases.missing.newId &&
      readCases.missing.doneEmpty &&
      !readCases.missing.doneWithData &&
      !readCases.missing.tokenNotValid &&
      !readCases.missing.outage &&
      JSON.stringify(readCases.newIdOffered) === "[207]" &&
      readCases.text.message === "Record not found" &&
      readCases.text.details === "a; b",
  );

  // 11. The REST core's reply envelope: optional keys may be omitted or null; extras are dropped
  const replyBase = { status: "SUCCESS", statusCode: 200, timestamp: "2026-12-10T10:00:00+06:00" };
  const replyNulls = coreReplySchema.safeParse({
    ...replyBase,
    errors: null,
    idempotencyKey: null,
    message: null,
    data: null,
    traceId: "x",
  });
  const replyCases = {
    omitted: coreReplySchema.safeParse(replyBase).success,
    nulls: replyNulls.success,
    extraDropped: replyNulls.success && !("traceId" in replyNulls.data),
    noTimestamp: coreReplySchema.safeParse({ status: "SUCCESS", statusCode: 200 }).success,
    textCode: coreReplySchema.safeParse({ ...replyBase, statusCode: "200" }).success,
    // The core's error items: objects, field and message may be null
    errorItems: coreReplySchema.safeParse({
      ...replyBase,
      status: "FAILED",
      statusCode: 413,
      errors: [{ code: "FOURZ13", field: null, message: "java.lang.Exception: at ..." }],
    }),
    textErrors: coreReplySchema.safeParse({ ...replyBase, errors: ["Record not found"] }).success,
  };
  const errorItem = replyCases.errorItems.success ? replyCases.errorItems.data.errors?.[0] : null;
  recordTest(
    "11. Core Reply Schema: errors, idempotencyKey, message and data may be omitted or null (null reads as missing); extra keys are dropped; status, a numeric statusCode and timestamp are required; errors are { code, field, message } items, never plain text",
    Object.keys(replyCases),
    { ...replyCases, errorItems: errorItem },
    replyCases.omitted &&
      replyNulls.success &&
      replyNulls.data.data === undefined &&
      replyNulls.data.message === undefined &&
      replyCases.extraDropped &&
      !replyCases.noTimestamp &&
      !replyCases.textCode &&
      errorItem?.code === "FOURZ13" &&
      errorItem.field === undefined &&
      !replyCases.textErrors,
  );

  // 12. The core's login data: only the fields the session uses; optional user fields nullable
  const loginData = {
    userId: "MA0329900",
    user: {
      signOnName: "MA032990",
      userName: null,
      branchCode: "JB9999",
      roleId: null,
      timeOutMinutes: null,
      txnDate: null,
      initLogin: null,
      commandLine: null,
      email: "",
    },
    userActivity: { isActive: true, roleId: "DEVELOPER" },
    authenticated: true,
    jwtToken: "jwt",
    extra: 1,
  };
  const loginParsed = coreLoginDataSchema.safeParse(loginData);
  const loginCases = {
    nullableAccepted: loginParsed.success,
    extrasDropped:
      loginParsed.success &&
      !("extra" in loginParsed.data) &&
      !("signOnName" in loginParsed.data.user) &&
      !("email" in loginParsed.data.user),
    blankUserId: coreLoginDataSchema.safeParse({ ...loginData, userId: "  " }).success,
    noToken: coreLoginDataSchema.safeParse({ ...loginData, jwtToken: undefined }).success,
  };
  recordTest(
    "12. Core Login Data Schema: nullable optional user fields accepted, every other field (signOnName included) dropped; a blank userId or missing token refused",
    Object.keys(loginCases),
    loginCases,
    loginCases.nullableAccepted &&
      loginCases.extrasDropped &&
      !loginCases.blankUserId &&
      !loginCases.noToken,
  );

  // 13. Screen modes: a popup URL or a docked tab carries only IDLE, VIEW or EDIT
  const urlMode = (mode: string) => popupSearchParamsSchema.parse({ mode }).mode ?? "dropped";
  const dockMode = (screenMode: string) =>
    dockTabPayloadSchema.safeParse({ screenId: "S1", title: "T", componentName: "C", screenMode })
      .success;
  const modeCases = {
    url: ["IDLE", "VIEW", "EDIT", "INPUT", "AUTHORIZE", "SEE"].map(urlMode),
    dock: ["IDLE", "VIEW", "EDIT", "INPUT", "AUTHORIZE"].map(dockMode),
  };
  recordTest(
    "13. Screen Modes: the popup URL keeps IDLE, VIEW and EDIT and drops any other mode; a docked tab with another mode is refused",
    { url: "IDLE VIEW EDIT INPUT AUTHORIZE SEE", dock: "IDLE VIEW EDIT INPUT AUTHORIZE" },
    modeCases,
    modeCases.url.join() === "IDLE,VIEW,EDIT,dropped,dropped,dropped" &&
      modeCases.dock.join() === "true,true,true,false,false",
  );

  // 14. The core's response codes: one row per code, keyed by its name, each code once
  const statusRows = Object.entries(CoreStatus);
  const categories = new Set<string>(Object.values(CoreStatusCategory));
  const tableCases = {
    rows: statusRows.length,
    keyIsName: statusRows.every(([key, row]) => key === row.name),
    uniqueCodes: new Set(statusRows.map(([, row]) => row.code)).size === statusRows.length,
    knownCategories: statusRows.every(([, row]) => categories.has(row.category)),
    httpStatuses: statusRows.every(([, row]) => row.http >= 100 && row.http <= 599),
    lookup: coreStatusOf(413)?.name === "FOURZ13" && coreStatusOf(999) === undefined,
  };
  recordTest(
    "14. Core Status Table: every row is keyed by its name, each response code appears once, in a known category and with an HTTP status; a code that isn't a row has no row",
    Object.keys(tableCases),
    tableCases,
    tableCases.keyIsName &&
      tableCases.uniqueCodes &&
      tableCases.knownCategories &&
      tableCases.httpStatuses &&
      tableCases.lookup,
  );

  // 15. coreOutcome: the four codes with their own meaning, then each family, then unknown codes
  const outcomeOf = (codes: number[]) => codes.map(coreOutcome);
  const outcomeCases = {
    done: outcomeOf([200, 202]),
    inProgress: outcomeOf([204]),
    newRecord: outcomeOf([207]),
    notFound: outcomeOf([413]),
    sessionEnded: outcomeOf([401, 402, 403, 404, 406]),
    denied: outcomeOf([417, 419, 422]),
    outage: outcomeOf([500, 503]),
    refused: outcomeOf([201, 400, 409, 416, 418, 437]),
    unknown: outcomeOf([405, 999]),
  };
  const all = (outcomes: string[], expected: CoreOutcome) =>
    outcomes.every((outcome) => outcome === expected);
  recordTest(
    "15. coreOutcome: 200/202 done, 204 in progress, 207 new record, 413 not found; AUTHENTICATION ends the session, AUTHORIZATION is denied, SYSTEM is an outage; every other code, and one that isn't a row, is refused",
    outcomeCases,
    outcomeCases,
    all(outcomeCases.done, CoreOutcome.DONE) &&
      all(outcomeCases.inProgress, CoreOutcome.IN_PROGRESS) &&
      all(outcomeCases.newRecord, CoreOutcome.NEW_RECORD) &&
      all(outcomeCases.notFound, CoreOutcome.NOT_FOUND) &&
      all(outcomeCases.sessionEnded, CoreOutcome.SESSION_ENDED) &&
      all(outcomeCases.denied, CoreOutcome.DENIED) &&
      all(outcomeCases.outage, CoreOutcome.OUTAGE) &&
      all(outcomeCases.refused, CoreOutcome.REFUSED) &&
      all(outcomeCases.unknown, CoreOutcome.REFUSED),
  );

  // 16. The core's 404 is an invalid token and its 413 is the missing record, never the reverse
  const trapCases = {
    code404: coreOutcome(CoreStatus.FOURZ4.code),
    code413: coreOutcome(CoreStatus.FOURZ13.code),
    http413: CoreStatus.FOURZ13.http,
  };
  recordTest(
    "16. Core 404 vs 413: code 404 (FOURZ4, token not valid) ends the session; code 413 (FOURZ13) is the missing record, answered with HTTP 404",
    ["FOURZ4", "FOURZ13"],
    trapCases,
    trapCases.code404 === CoreOutcome.SESSION_ENDED &&
      trapCases.code413 === CoreOutcome.NOT_FOUND &&
      trapCases.http413 === 404,
  );

  // Final Summary
  console.log("\n================================================================================");
  const passedTests = testCases.filter((t) => t.passed).length;
  const failedTests = testCases.filter((t) => !t.passed).length;

  if (failedTests === 0) {
    console.log(
      `\x1b[32m✔ SUCCESS: ALL ${passedTests} DOMAIN SCHEMA CAPABILITIES VALIDATED 100% CLEAN!\x1b[0m`,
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
