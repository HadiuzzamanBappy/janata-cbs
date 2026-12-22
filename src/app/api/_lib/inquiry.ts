import { composeInquiryQuery, inquiryPageSize } from "@/lib/cbs-inquiry-spec";
import { parseInquiryConfig, readCoreRecord } from "@/lib/data-parsers";
import {
  type CoreEnvelope,
  type CoreReply,
  DEFAULT_SERVICE,
  inquiryRunDataSchema,
  isReplyDone,
  SERVICE_NAME_PATTERN,
} from "@/lib/data-schemas";
import { CbsControlTable, CbsRecordFunction, CbsRequestType, CoreStatus } from "@/types";
import { failedReadStatus } from "./response";

export type InquiryResolution =
  | { readonly ok: true; readonly envelope: CoreEnvelope }
  | { readonly ok: false; readonly status: CoreStatus; readonly message: string };

/** Reads the saved inquiry (`GET INQUIRY S <id>`) through the proxy's cached dispatch. */
export type InquiryDefinitionLoader = (envelope: CoreEnvelope) => Promise<CoreReply>;

const refuse = (status: CoreStatus, message: string): InquiryResolution => ({
  ok: false,
  status,
  message,
});

/**
 * Turns the browser's inquiry run (`GET` + `Q`, the inquiry ID in `recordId`, the operator's
 * filters in `data.queryString`) into the search for the core, `GET` + `Q` on the inquiry's
 * controller with `data { inqType, perPage, curPage, queryData }`, built only from the saved
 * inquiry (read with `GET` + `S`): its controller and service, its fixed selection, the session
 * branch for a branch-wise inquiry (`composeInquiryQuery`), and the page size. Nothing the
 * browser sends can pick another table, drop a fixed condition or read another branch.
 */
export async function resolveInquiryEnvelope(
  request: CoreEnvelope,
  load: InquiryDefinitionLoader,
): Promise<InquiryResolution> {
  const inquiryId = request.recordId.trim().toUpperCase();
  if (!inquiryId) return refuse(CoreStatus.FOURZ18, "Inquiry ID (recordId) is required");
  const filters = inquiryRunDataSchema.safeParse(request.data);
  if (!filters.success) {
    return refuse(CoreStatus.FOURZ0, filters.error.issues[0]?.message || "Invalid inquiry filters");
  }

  const res = await load({
    ...request,
    servicePath: DEFAULT_SERVICE,
    requestType: CbsRequestType.GET,
    controlName: CbsControlTable.INQUIRY_CONFIG,
    recordFunction: CbsRecordFunction.SEE,
    recordId: inquiryId,
    idempotencyKey: undefined,
    data: {},
  });
  const stored = isReplyDone(res) ? readCoreRecord(res.data) : undefined;
  if (!stored) {
    return refuse(failedReadStatus(res), res.message || `Inquiry "${inquiryId}" not found`);
  }
  const definition = parseInquiryConfig(stored.record);
  if (!definition.success) {
    return refuse(CoreStatus.FOURZ37, `Inquiry "${inquiryId}" has an invalid definition`);
  }

  const info = definition.data.INQInfo;
  const controller = info.controllerName.trim().toUpperCase();
  if (!controller) {
    return refuse(CoreStatus.FOURZ37, `Inquiry "${inquiryId}" has no target controller`);
  }
  const servicePath = info.inqServicePath.trim() || DEFAULT_SERVICE;
  if (!SERVICE_NAME_PATTERN.test(servicePath)) {
    return refuse(CoreStatus.FOURZ37, `Inquiry "${inquiryId}" has an invalid service path`);
  }

  const query = composeInquiryQuery(definition.data, filters.data.queryString, request.branchCode);
  if (!query.ok) return refuse(CoreStatus.FOURZ0, query.error);

  return {
    ok: true,
    envelope: {
      ...request,
      servicePath,
      controlName: controller,
      requestType: CbsRequestType.GET,
      recordFunction: CbsRecordFunction.QUERY,
      recordId: "",
      data: {
        inqType: info.inqType,
        perPage: inquiryPageSize(info),
        curPage: filters.data.curPage ?? 1,
        queryData: query.queryData,
      },
    },
  };
}
