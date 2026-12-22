import { cbs } from "@/lib/cbs-client";
import {
  deriveInquiryColumnMeta,
  inquiryPageSize,
  serializeCriteriaToWire,
} from "@/lib/cbs-inquiry-spec";
import { toIsoTemporal } from "@/lib/core-utils";
import { readCoreRecords } from "@/lib/data-parsers";
import {
  type CoreRecord,
  type FilterCriteriaMap,
  type InquiryConfigRecord,
  isReplyDone,
} from "@/lib/data-schemas";

/**
 * One page of an inquiry: its rows, each a core record (`{ recordId, record }`, as the core sent
 * it), and whether more may follow (the page came back full).
 */
export interface InquiryPage {
  readonly rows: CoreRecord[];
  readonly hasMore: boolean;
}

/**
 * Runs the saved inquiry `inquiryId` with the operator's filters and returns one page of rows
 * (`curPage`) and whether more exist. `/api/proxy` resolves everything else from the saved
 * definition, the page size included. `config` (the same definition, already loaded for the
 * screen) supplies the filter fields, the page size and the date columns. Throws the core's
 * message on rejection and rethrows an abort; callers own the loading state and the single toast.
 */
export async function runInquiry(
  inquiryId: string,
  config: InquiryConfigRecord,
  criteria: FilterCriteriaMap,
  signal?: AbortSignal,
  curPage = 1,
): Promise<InquiryPage> {
  const queryString = serializeCriteriaToWire(criteria, config.INQSelectField);
  const res = await cbs.send(cbs.inquiry.executeQuery(inquiryId, queryString, curPage), {
    silent: true,
    signal,
  });
  if (!isReplyDone(res)) {
    throw new Error(res.message || `Core rejected inquiry ${inquiryId}`);
  }
  const rows = readCoreRecords(res.data);
  const hasMore = rows.length >= inquiryPageSize(config.INQInfo);
  // Inbound dates become ISO once, here, for the table, sorting and exports alike
  const dateColumns = config.INQDef.filter(
    (col) => deriveInquiryColumnMeta(col).format === "date",
  ).map((col) => col.fieldName);
  if (dateColumns.length === 0) return { rows, hasMore };
  return {
    hasMore,
    rows: rows.map((row) => {
      const record = { ...row.record };
      for (const name of dateColumns) record[name] = toIsoTemporal(record[name]);
      return { ...row, record };
    }),
  };
}
