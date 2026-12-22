import "server-only";

import type { CoreWireReply } from "@/lib/data-schemas";
import {
  CbsCorePath,
  CbsRecordFunction,
  CbsRequestType,
  CoreStatus,
  coreStatusOf,
  isAllowedPair,
} from "@/types";
import {
  handleList,
  handleLogin,
  handleLogout,
  handleNewId,
  handleQuery,
  handleRead,
  handleWrite,
  refuseToken,
} from "./handlers";
import { coreFail } from "./response-factory";
import { readTransaction } from "./transaction";

/** What the offline core answers: the HTTP status the core answers with, and the reply as sent. */
export interface MockAnswer {
  readonly httpStatus: number;
  readonly reply: CoreWireReply;
}

/** A `/transaction` request: read strictly, then routed by its pair. */
function transact(body: unknown): CoreWireReply {
  const read = readTransaction(body);
  if (!read.ok) return read.reply;
  const { request } = read;
  const { requestType, recordFunction } = request.context;
  if (!isAllowedPair(requestType, recordFunction)) {
    return coreFail(CoreStatus.FOURZ0, `No request ${requestType} + ${recordFunction}`);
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

/** Every path but the login needs the bearer token the login issued. */
function route(path: CbsCorePath, body: unknown, token: string): CoreWireReply {
  if (path === CbsCorePath.LOGIN) return handleLogin(body);
  const refused = refuseToken(token);
  if (refused) return refused;
  return path === CbsCorePath.LOGOUT ? handleLogout() : transact(body);
}

/**
 * The offline core (`DATA_SOURCE=static`): answers the same paths, REST bodies and bearer token as
 * the core at `CORE_URL`, from the tables in `@mock/db`, with the core's codes (`CoreStatus`) and
 * their HTTP statuses. `sendToCore` calls it instead of `fetch`, so the request builder, the reply
 * check and `flattenCoreData` run offline exactly as they do live.
 */
export function mockCore(path: CbsCorePath, body: unknown, token: string): MockAnswer {
  const reply = route(path, body, token);
  return { httpStatus: coreStatusOf(reply.statusCode)?.http ?? 500, reply };
}
