import { composeInquiryQuery, inquiryPageSize } from "@/lib/cbs-inquiry-spec";
import { parseInquiryConfig, readCoreRecord } from "@/lib/data-parsers";
import {
  type CoreReply,
  type CoreRequest,
  DEFAULT_SERVICE,
  inquiryRunDataSchema,
  isReplyDone,
  SERVICE_NAME_PATTERN,
} from "@/lib/data-schemas";
import { CbsControlTable, CbsRecordFunction, CbsRequestType, CoreStatus } from "@/types";
import { failedReadStatus } from "./response";

export type InquiryResolution =
  | { readonly ok: true; readonly request: CoreRequest }
  | { readonly ok: false; readonly status: CoreStatus; readonly message: string };

/** Reads the saved inquiry (`GET INQUIRY S <id>`) through the proxy's cached dispatch. */
export type InquiryDefinitionLoader = (request: CoreRequest) => Promise<CoreReply>;

const refuse = (status: CoreStatus, message: string): InquiryResolution => ({
  ok: false,
  status,
  message,
});

/**
 * Turns the browser's inquiry run (`GET` + `Q`, `data { recordId, queryString, curPage }`: the
 * saved inquiry's ID, the operator's filters and the page) into the search for the core, `GET` +
 * `Q` on the inquiry's controller with `data { inqType, perPage, curPage, queryData }`, built only
 * from the saved inquiry (read with `GET` + `S`): its controller and service, its fixed selection,
 * the session branch for a branch-wise inquiry (`composeInquiryQuery`), and the page size. Nothing
 * the browser sends can pick another table, drop a fixed condition or read another branch.
 */
export async function resolveInquiryRequest(
  request: CoreRequest,
  load: InquiryDefinitionLoader,
): Promise<InquiryResolution> {
  const run = inquiryRunDataSchema.safeParse(request.data);
  if (!run.success) {
    return refuse(CoreStatus.FOURZ0, run.error.issues[0]?.message || "Invalid inquiry run");
  }
  const { recordId: inquiryId, queryString, curPage } = run.data;
  const { idempotencyKey: _key, ...context } = request.context;

  const res = await load({
    context: {
      ...context,
      servicePath: DEFAULT_SERVICE,
      requestType: CbsRequestType.GET,
      controlName: CbsControlTable.INQUIRY_CONFIG,
      recordFunction: CbsRecordFunction.SEE,
    },
    data: { recordId: inquiryId },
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

  const query = composeInquiryQuery(definition.data, queryString, context.branchCode);
  if (!query.ok) return refuse(CoreStatus.FOURZ0, query.error);

  return {
    ok: true,
    request: {
      context: {
        ...context,
        servicePath,
        controlName: controller,
        requestType: CbsRequestType.GET,
        recordFunction: CbsRecordFunction.QUERY,
      },
      data: {
        inqType: info.inqType,
        perPage: inquiryPageSize(info),
        curPage,
        queryData: query.queryData,
      },
    },
  };
}
