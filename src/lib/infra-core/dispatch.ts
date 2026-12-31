import "server-only";

import { resolveService, serviceNameOf } from "@/lib/core-config/server";
import { logger } from "@/lib/core-logger";
import {
  buildCoreReply,
  type CoreReply,
  type CoreRequest,
  DEFAULT_SERVICE,
  isReplyDone,
  requestRecordId,
} from "@/lib/data-schemas";
import { CbsCorePath, CoreStatus } from "@/types";
import { isStaticMode, sendToCore } from "./rest-client";

const coreLogger = logger.withContext("CORE");

/**
 * Posts a request, as it is, to the service named by its `servicePath` (`default` = the core): the
 * REST `{ context, data }` body at the service's base URL + `/transaction`, with the core login
 * token. The reply is the core's envelope, its `data` and `statusCode` as the core sent them. An
 * unregistered service is `FIVEZ3` and is never sent to the core. Offline (`DATA_SOURCE=static`)
 * the mock core answers for every service.
 */
export async function dispatch(request: CoreRequest, token: string): Promise<CoreReply> {
  const { context } = request;
  const service = resolveService(isStaticMode() ? DEFAULT_SERVICE : context.servicePath);
  const label = `${context.requestType} ${context.recordFunction} ${context.controlName}`;
  if (!service) {
    const name = serviceNameOf(context.servicePath);
    coreLogger.error(`No route for service "${name}": set SERVICE_${name.toUpperCase()}_URL`, {
      requestType: context.requestType,
      controlName: context.controlName,
    });
    return buildCoreReply(CoreStatus.FIVEZ3, {
      message: `Service "${name}" is not available`,
      idempotencyKey: context.idempotencyKey,
    });
  }

  request = { ...request, context: { ...request.context, authLevel: 0 } }; // TEMPORARY: zero auth
  coreLogger.debug(`→ ${service.name} ${label}`, request);
  const reply = await sendToCore(CbsCorePath.TRANSACTION, request, token, service);

  // Failures are logged with the request that triggered them; the record's `data` stays out of the
  // log, since it holds customer details.
  if (!isReplyDone(reply)) {
    coreLogger.warn(`← ${reply.statusCode} for ${label}`, {
      recordId: requestRecordId(request),
      message: reply.message,
      errors: reply.errors,
    });
  }
  return reply;
}
