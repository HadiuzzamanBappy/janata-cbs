/**
 * Inquiries: the saved INQUIRY record (filters, columns, row buttons), the search the browser sends,
 * the filter state carried between windows, and the result rows.
 */
import { z } from "zod";
import { CBS_COMMAND_LETTERS, CBS_INQUIRY_STEP } from "@/types";
import { auditDataSchema, DEFAULT_SERVICE } from "./common-schema";

export const INQUIRY_OPERANDS = [
  "EQ",
  "NE",
  "GT",
  "GE",
  "LT",
  "LE",
  "RG",
  "CT",
  "SW",
  "EW",
  "LK",
] as const;

export type SelectionOperand = (typeof INQUIRY_OPERANDS)[number];

const INQUIRY_FIELD_TYPES = ["text", "number", "date", "select"] as const;
export type InquiryFieldType = (typeof INQUIRY_FIELD_TYPES)[number];

const selectionOperandSchema = z.enum(INQUIRY_OPERANDS);
const inquiryFieldTypeSchema = z.enum(INQUIRY_FIELD_TYPES);

/** Pattern-match operands only make sense on text filters. */
const TEXT_ONLY_OPERANDS: ReadonlySet<SelectionOperand> = new Set(["CT", "SW", "EW", "LK"]);

/** Narrows any string to a known operand (case-sensitive: operands are stored upper-case). */
export function isSelectionOperand(value: string): value is SelectionOperand {
  return selectionOperandSchema.safeParse(value).success;
}

/** Whether a filter of this type accepts the operand (pattern operands are text-only). */
export function isOperandAllowed(type: InquiryFieldType, operand: SelectionOperand): boolean {
  return type === "text" || !TEXT_ONLY_OPERANDS.has(operand);
}

/** Filter and column names the core accepts: letters, digits, `_` and `.` (e.g. `auditData.recStatus`). */
export const INQUIRY_FIELD_NAME_PATTERN = /^[A-Za-z0-9_.]+$/;

/**
 * A text setting, trimmed once here so no reader trims it again; missing or blank = `fallback`, so
 * a stored record, a designer draft and the proxy read a cleared setting the same way.
 */
const trimmedText = (fallback = "") =>
  z
    .string()
    .default("")
    .transform((text) => text.trim() || fallback);

const inqSelectFieldSchema = z.object({
  selectFieldName: trimmedText(),
  selectFieldDisplay: trimmedText(),
  selectFieldType: inquiryFieldTypeSchema.default("text"),
  selectFieldOperator: selectionOperandSchema.default("EQ"),
  selectFieldOperatorFixed: trimmedText(),
  selectFieldValue: z.string().default(""),
  selectFieldRequired: z.boolean().default(false),
});

export type INQSelectField = z.infer<typeof inqSelectFieldSchema>;

const inqDefSchema = z.object({
  fieldName: trimmedText(),
  fieldDisplay: trimmedText(),
  fieldType: trimmedText("DC"),
  fieldFunc: trimmedText(),
  fieldRowCol: trimmedText("1,1"),
  fieldLength: trimmedText("20,L"),
  dataPassable: z.boolean().default(false),
});

export type INQDef = z.infer<typeof inqDefSchema>;

const inqCmdSchema = z.object({
  cmdFor: trimmedText(),
  cmdButton: trimmedText(),
});

export type INQCmd = z.infer<typeof inqCmdSchema>;

/**
 * `<SCREEN[,VERSION]> <command letter> [row field...]`, e.g. `USERS,NEWUSER I empBankId`. The
 * letters are `CBS_COMMAND_LETTERS`, the ones a typed command accepts.
 */
const COMMAND_PATTERN = new RegExp(`^\\S+\\s+[${CBS_COMMAND_LETTERS.join("")}](\\s+\\S+)*$`);

/** Whether a row button command (a template or one the row supplies) has the `SCREEN FUNCTION [...]` shape. */
export function isRowCommand(command: string): boolean {
  return COMMAND_PATTERN.test(command.trim());
}

/** Command tokens (any case) that resolve to the row's key: `@ID`, or `recordId`, the key's own name. */
export const INQUIRY_ID_TOKENS: readonly string[] = ["@ID", "RECORDID"];

const inqInfoSchema = z.object({
  controllerName: trimmedText(),
  description: trimmedText(),
  pageOrientation: z.enum(["Portrait", "Landscape"]).default("Portrait"),
  perpageItem: trimmedText("30"),
  showSerial: z.boolean().default(false),
  showPagination: z.boolean().default(false),
  showBranchWise: z.boolean().default(false),
  inqType: trimmedText("DFT"),
  rptControllerName: trimmedText(),
  fixedSelection: z.string().default(""),
  inqServicePath: trimmedText(DEFAULT_SERVICE),
  cmdFromInternal: z.boolean().default(false),
  cmdFieldName: trimmedText(),
});

export type INQInfo = z.infer<typeof inqInfoSchema>;

export const inquiryConfigRecordSchema = z.object({
  INQInfo: inqInfoSchema.prefault({}),
  INQSelectField: z.array(inqSelectFieldSchema).default([]),
  INQDef: z.array(inqDefSchema).default([]),
  INQCmds: z.array(inqCmdSchema).default([]),
  auditData: auditDataSchema.optional(),
});

export type InquiryConfigRecord = z.infer<typeof inquiryConfigRecordSchema>;

/** Filter field of branch-wise inquiries. `/api/proxy` adds it, pinned to the session's branch. */
export const INQUIRY_BRANCH_FIELD = "branchCode";

/** One condition of an inquiry search (`data.queryData` of `GET` + `Q`), as the core reads it. */
export interface InquiryQueryCriterion {
  readonly queryField: string;
  /** Lowercase (`eq`, `ne`, …). */
  readonly queryOperator: string;
  readonly queryValue: string;
}

/**
 * One search condition: an operator's filter as the browser sends it (name, type and lock come from
 * the config), and also a parsed fixed-selection statement or the branch pin.
 */
const inquiryOperatorCriterionSchema = z.strictObject({
  selectFieldName: z
    .string()
    .trim()
    .regex(INQUIRY_FIELD_NAME_PATTERN, "Filter field names are letters, digits, _ and ."),
  selectFieldOperator: selectionOperandSchema,
  selectFieldValue: z.string().trim().min(1, "A filter value is required"),
});

export type InquiryOperatorCriterion = z.infer<typeof inquiryOperatorCriterionSchema>;

/**
 * `data` of an inquiry search (GET + Q). The browser sends the inquiry ID (`recordId`) and the operator's
 * filters only: `/api/proxy` resolves the controller, service, fixed selection, branch and row
 * cap from the saved inquiry, so none of them can be chosen by the browser.
 */
export const inquiryRunDataSchema = z.strictObject({
  queryString: z.array(inquiryOperatorCriterionSchema).max(100),
  curPage: z.number().int().positive().default(1),
});

/** One operator's filter input on the criteria screen, keyed by field name in `FilterCriteriaMap`. */
const filterCriterionSchema = z.object({
  value: z.string(),
  operand: selectionOperandSchema,
});
export type FilterCriterion = z.infer<typeof filterCriterionSchema>;

/** Validates criteria restored from storage (popup hand-off) before they reach the UI. */
export const filterCriteriaMapSchema = z.record(z.string(), filterCriterionSchema);
export type FilterCriteriaMap = z.infer<typeof filterCriteriaMapSchema>;

/**
 * Inquiry state persisted on a workbench tab and carried across popups and dock-backs. The
 * popup → shell dock message validates it with this schema before it reaches the store.
 */
export const inquiryTabStateSchema = z.object({
  step: z.enum(CBS_INQUIRY_STEP).optional(),
  criteria: filterCriteriaMapSchema.optional(),
  currentPage: z.number().int().positive().optional(),
});
export type InquiryTabState = z.infer<typeof inquiryTabStateSchema>;

/** A result row. `recordId` is the core's key, or "" when the row has none (no key is invented). */
const inquiryRowSchema = z.looseObject({ recordId: z.string() });
export type InquiryRow = z.infer<typeof inquiryRowSchema>;

/**
 * Inquiry search result as `/api/proxy` returns it: rows parsed once on the server (one page), and
 * `hasMore`, true when a full page came back (the core sends no total count).
 */
export const inquiryResultSchema = z.object({
  rows: z.array(inquiryRowSchema),
  hasMore: z.boolean(),
});
export type InquiryResult = z.infer<typeof inquiryResultSchema>;
