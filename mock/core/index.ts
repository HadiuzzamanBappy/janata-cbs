import "server-only";

import type { CoreReply } from "@/lib/data-schemas";
import { CbsCorePath, CbsRecordFunction, CbsRequestType, isAllowedPair } from "@/types";
import {
  handleList,
  handleLogin,
  handleLogout,
  handleNewId,
  handleQuery,
  handleRead,
  handleWrite,
} from "./handlers";
import { coreFail, MOCK_STATUS } from "./response-factory";
import { readTransaction } from "./transaction";

/**
 * The offline core (`DATA_SOURCE=static`): answers the same paths and REST bodies as the core at
 * `CORE_URL`, from the tables in `@mock/db`. `sendToCore` calls it instead of `fetch`, so the
 * request builder, the reply check and `flattenCoreData` run offline exactly as they do live.
 */
export function mockCore(path: CbsCorePath, body: unknown): CoreReply {
  if (path === CbsCorePath.LOGIN) return handleLogin(body);
  if (path === CbsCorePath.LOGOUT) return handleLogout();

  const request = readTransaction(body);
  const { requestType, recordFunction } = request.context;
  if (!isAllowedPair(requestType, recordFunction)) {
    return coreFail(MOCK_STATUS.BAD_REQUEST, `No request ${requestType} + ${recordFunction}`);
  }
  if (requestType !== CbsRequestType.GET) return handleWrite(request);
  switch (recordFunction) {
    case CbsRecordFunction.LIST:
      return handleList(request);
    case CbsRecordFunction.NEW_ID:
      return handleNewId(request);
    case CbsRecordFunction.QUERY:
      return handleQuery(request);
    default:
      return handleRead(request);
  }
}
