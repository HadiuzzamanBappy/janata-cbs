import {
  type INQInfo,
  type InquiryFieldType,
  isOperandAllowed,
  type SelectionOperand,
} from "@/lib/data-schemas";

export interface InquiryOperandOption {
  readonly value: SelectionOperand;
  readonly label: string;
}

/** Every operand the core accepts (`INQUIRY_OPERANDS`), with its label for the filter screen. */
export const INQUIRY_OPERAND_OPTIONS: readonly InquiryOperandOption[] = [
  { value: "EQ", label: "Equal to" },
  { value: "GT", label: "Greater than" },
  { value: "LT", label: "Less than" },
  { value: "GE", label: "Greater than or equal" },
  { value: "LE", label: "Less than or equal" },
  { value: "RG", label: "Between" },
  { value: "CT", label: "Contains" },
  { value: "SW", label: "Starts with" },
  { value: "EW", label: "Ends with" },
  { value: "NE", label: "Not equal to" },
  { value: "LK", label: "Like (*)" },
];

/** The operands a filter of this type offers (pattern operands are text-only). */
export function operandOptionsFor(type: InquiryFieldType): readonly InquiryOperandOption[] {
  return INQUIRY_OPERAND_OPTIONS.filter((o) => isOperandAllowed(type, o.value));
}

/** Rows per page when `INQInfo.perpageItem` isn't a positive whole number. */
const DEFAULT_PAGE_SIZE = 30;

/** The page size of an inquiry without paging (`showPagination` off): one large page. */
export const INQUIRY_UNPAGED_MAX_ROWS = 1000;

/**
 * Rows per page, for the proxy and the table: `perpageItem` when the inquiry pages, otherwise
 * one page of `INQUIRY_UNPAGED_MAX_ROWS`.
 */
export function inquiryPageSize(info: Pick<INQInfo, "perpageItem" | "showPagination">): number {
  if (!info.showPagination) return INQUIRY_UNPAGED_MAX_ROWS;
  const size = Number(info.perpageItem);
  return Number.isInteger(size) && size > 0 ? size : DEFAULT_PAGE_SIZE;
}
