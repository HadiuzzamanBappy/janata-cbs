import "server-only";

import { resolveService, serviceNameOf } from "@/lib/core-config/server";
import { logger } from "@/lib/core-logger";
import { flattenCoreData } from "@/lib/data-parsers";
import {
  buildCoreReply,
  type CoreEnvelope,
  type CoreReply,
  DEFAULT_SERVICE,
  isReplyDone,
} from "@/lib/data-schemas";
import { CbsCorePath, CoreStatus } from "@/types";
import { isStaticMode, sendToCore, toCoreRequest } from "./rest-client";

const coreLogger = logger.withContext("CORE");

/**
 * Dispatches a CBS envelope to the service named by `servicePath` (`default` = the core) as a REST
 * `{ context, data }` request to its base URL + `/transaction`, with the core login token. The reply
 * is the core's envelope with its `data` flat (`flattenCoreData`); its `statusCode` is kept as the
 * core sent it. An unregistered service is `FIVEZ3` and is never sent to the core. Offline
 * (`DATA_SOURCE=static`) the mock core answers for every service.
 */
export async function dispatch(envelope: CoreEnvelope, token: string): Promise<CoreReply> {
  const service = isStaticMode()
    ? resolveService(DEFAULT_SERVICE)
    : resolveService(envelope.servicePath);
  const request = `${envelope.requestType} ${envelope.recordFunction} ${envelope.controlName}`;
  if (!service) {
    const name = serviceNameOf(envelope.servicePath);
    coreLogger.error(`No route for service "${name}": set SERVICE_${name.toUpperCase()}_URL`, {
      requestType: envelope.requestType,
      controlName: envelope.controlName,
    });
    return buildCoreReply(CoreStatus.FIVEZ3, {
      message: `Service "${name}" is not available`,
      idempotencyKey: envelope.idempotencyKey,
    });
  }

  coreLogger.debug(`→ ${service.name} ${request}`, envelope);
  const reply = await sendToCore(CbsCorePath.TRANSACTION, toCoreRequest(envelope), token, service);

  // Failures are logged with the request that triggered them; the record's `data` stays out of the
  // log, since it holds customer details.
  if (!isReplyDone(reply)) {
    coreLogger.warn(`← ${reply.statusCode} for ${request}`, {
      recordId: envelope.recordId,
      message: reply.message,
      errors: reply.errors,
    });
  }
  return reply.data === undefined ? reply : { ...reply, data: flattenCoreData(reply.data) };
}
