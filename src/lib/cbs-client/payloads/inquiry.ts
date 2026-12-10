import type { CbsWirePayload, InquiryOperatorCriterion } from "@/lib/data-schemas";
import { CbsControlTable, CbsRecordFunction, CbsRequestType } from "@/types";
import { createModelPayloads } from "./base-model";

/**
 * INQUIRY definition maintenance (get, list, save, authorize...) under the base record verbs:
 * one instance shared by the inquiry-schema query and `cbs.inquiryConfig`.
 */
export const inquiryConfigPayloads = createModelPayloads(CbsControlTable.INQUIRY_CONFIG);

/**
 * Runtime inquiry payload builder. Table definition maintenance (get, list, save) is handled by
 * `inquiryConfigPayloads` above (`cbs.inquiryConfig`).
 */
export const inquiryPayloads = {
  /**
   * Run a saved inquiry (`GET` + `Q`). The browser names the inquiry (its INQUIRY record ID) and
   * sends the operator's filter values and the page; `/api/proxy` builds the search from the saved
   * definition (controller, service, fixed selection, branch, page size).
   */
  executeQuery: (
    inquiryId: string,
    queryString: readonly InquiryOperatorCriterion[] = [],
    curPage = 1,
  ): CbsWirePayload => ({
    requestType: CbsRequestType.GET,
    recordFunction: CbsRecordFunction.QUERY,
    recordId: inquiryId.trim().toUpperCase(),
    data: { queryString: [...queryString], curPage },
  }),
};
