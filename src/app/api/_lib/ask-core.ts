import { toCoreQueryData } from "@/lib/cbs-inquiry-spec";
import {
  type CoreReply,
  type CoreRequest,
  type InquiryQueryCriterion,
  isRecordMissing,
  isReplyDone,
} from "@/lib/data-schemas";
import { dispatch } from "@/lib/infra-core";
import {
  CbsAssociation,
  CbsControlTable,
  CbsListMode,
  CbsRecordFunction,
  CbsRequestType,
} from "@/types";

/** An inquiry's controller names a table's unauthorized copies with this suffix (`USERS$UNA`). */
const PENDING_CONTROLLER_SUFFIX = "$UNA";

const withContext = (
  request: CoreRequest,
  context: Partial<CoreRequest["context"]>,
): CoreRequest => ({ ...request, context: { ...request.context, ...context } });

/** `GET` + `S` on one copy of the record: the live one or the unauthorized one. */
const readCopy = (request: CoreRequest, association: CbsAssociation): CoreRequest =>
  withContext(request, { recordFunction: CbsRecordFunction.SEE, association });

/**
 * An inquiry search as the core takes it: its operators (`toCoreQueryData`), and the unauthorized
 * copies named by `data.association` instead of the controller's `$UNA`. The core refuses a search
 * with no condition, so that one goes as a list (`GET` + `L`), which answers in the same shape.
 */
function toCoreSearch(request: CoreRequest): CoreRequest {
  const { controlName } = request.context;
  const { inqType, perPage, curPage, queryData } = request.data;
  const conditions = queryData as readonly InquiryQueryCriterion[];
  const pending = controlName.endsWith(PENDING_CONTROLLER_SUFFIX);
  const table = pending ? controlName.slice(0, -PENDING_CONTROLLER_SUFFIX.length) : controlName;
  const association = pending ? { association: CbsAssociation.UNA } : {};

  if (conditions.length === 0) {
    return {
      context: {
        ...request.context,
        controlName: table,
        recordFunction: CbsRecordFunction.LIST,
        ...association,
      },
      data: { queryData: { listMode: CbsListMode.RECORDS, idQuery: "", perPage, curPage } },
    };
  }
  return {
    context: { ...request.context, controlName: table },
    data: {
      inqType,
      perPage,
      curPage,
      ...association,
      queryData: toCoreQueryData(conditions),
    },
  };
}

/** The same request in the core's own terms, where they differ from the app's (`askCore`). */
function toCoreTerms(request: CoreRequest): CoreRequest {
  const { requestType, recordFunction, controlName } = request.context;
  if (requestType === CbsRequestType.GET) {
    if (recordFunction === CbsRecordFunction.AUTHORIZE) {
      return readCopy(request, CbsAssociation.UNA);
    }
    return recordFunction === CbsRecordFunction.QUERY ? toCoreSearch(request) : request;
  }
  if (requestType !== CbsRequestType.PUT) return request;
  switch (recordFunction) {
    case CbsRecordFunction.AUTHORIZE:
    case CbsRecordFunction.VERIFY:
      return { ...request, data: { ...request.data, record: {} } };
    case CbsRecordFunction.INSERT_ONLY:
    case CbsRecordFunction.UPDATE:
      return controlName === CbsControlTable.MODEL_DEFINITION
        ? withContext(request, { recordFunction: CbsRecordFunction.UPSERT })
        : request;
    default:
      return request;
  }
}

/**
 * The one way a route asks the core. The app keeps its own terms (screens, rights, guards, cache);
 * where the core's differ, the request is turned into the core's here, at the last step
 * (CORE_CONTRACT §4):
 *
 * - `GET` + `S` reads the live copy, and only when there is none the unauthorized one, so a change
 *   that waits for approval never replaces the live record on other users' screens, and a missing
 *   record is `FOURZ13`. Asked without an `association` the core answers the unauthorized copy
 *   first, and a missing record with 500.
 * - `GET` + `A` reads the unauthorized copy. **It never reaches the core as `GET` + `A`, which
 *   authorizes the record.**
 * - `PUT` + `A` and `V` carry the empty `record` the core insists on.
 * - A model is saved with `PUT` + `M`: on its table the core's `N` saves nothing and its `U` loses
 *   the audit stamp.
 * - An inquiry search takes the core's operators (`toCoreSearch`).
 */
export async function askCore(request: CoreRequest, token: string): Promise<CoreReply> {
  const { requestType, recordFunction } = request.context;
  if (requestType !== CbsRequestType.GET || recordFunction !== CbsRecordFunction.SEE) {
    return dispatch(toCoreTerms(request), token);
  }
  const live = await dispatch(readCopy(request, CbsAssociation.LIVE), token);
  if (!isRecordMissing(live)) return live;
  // A model without unauthorized copies refuses the second read: the record is then just missing
  const pending = await dispatch(readCopy(request, CbsAssociation.UNA), token);
  return isReplyDone(pending) ? pending : live;
}
