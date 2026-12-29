import type { ModelProperty } from "@/lib/data-schemas";

const auditColumn = (
  SN: string,
  NAME: string,
  TYPE: ModelProperty["TYPE"],
  LENGTH: number,
  PROP: ModelProperty[] = [],
): ModelProperty => ({
  SN,
  NAME,
  TYPE,
  STRUCTURE: "S",
  LENGTH,
  REQUIRED: false,
  MODELNAME: "",
  PROP,
});

/** The column the core adds to every model: its audit stamp. */
export const AUDIT_DATA_COLUMN = auditColumn("0", "auditData", "Array", 0, [
  auditColumn("0_1", "recordStatus", "String", 4),
  auditColumn("0_2", "currNumber", "Number", 8),
  auditColumn("0_3", "inputter", "String", 65),
  auditColumn("0_4", "inputDateTime", "DateTime", 20),
  auditColumn("0_5", "inputChannel", "String", 65),
  auditColumn("0_6", "authorizer", "String", 65),
  auditColumn("0_7", "authDateTime", "DateTime", 20),
  auditColumn("0_8", "authChannel", "String", 65),
  auditColumn("0_9", "verifiers", "Array", 0, [
    auditColumn("0_9_1", "verifier", "String", 20),
    auditColumn("0_9_2", "verifiedDateTime", "DateTime", 20),
    auditColumn("0_9_3", "verificationChannel", "String", 65),
  ]),
  auditColumn("0_10", "auditor", "String", 20),
  auditColumn("0_11", "auditDateTime", "String", 65),
  auditColumn("0_12", "auditChannel", "String", 65),
  auditColumn("0_13", "branchCode", "String", 9),
  auditColumn("0_14", "department", "String", 9),
  auditColumn("0_15", "orgUnit", "String", 9),
  auditColumn("0_16", "deletedBy", "String", 65),
  auditColumn("0_17", "deleteDateTime", "DateTime", 20),
  auditColumn("0_18", "deleteChannel", "String", 65),
]);
