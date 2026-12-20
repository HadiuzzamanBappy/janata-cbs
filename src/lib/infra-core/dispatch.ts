import "server-only";

import { resolveService, serviceNameOf } from "@/lib/core-config/server";
import { logger } from "@/lib/core-logger";
import { flattenCoreData } from "@/lib/data-parsers";
import {
  type ApiResponse,
  type ApiStatus,
  apiStatusSchema,
  CBS_API_STATUS,
  type CoreEnvelope,
  DEFAULT_SERVICE,
} from "@/lib/data-schemas";
import { CbsCorePath } from "@/types";
import {
  isStaticMode,
  RestTransportError,
  sendToCore,
  toCoreRequest,
  UPSTREAM_STATUS,
} from "./rest-client";

const coreLogger = logger.withContext("CORE");

function failResponse(envelope: CoreEnvelope, statusCode: number, message: string): ApiResponse {
  return {
    status: CBS_API_STATUS.FAIL,
    statusCode,
    message,
    idempotencyKey: envelope.idempotencyKey ?? "",
    errors: [message],
    timestamp: new Date().toISOString(),
    data: null,
  };
}

/**
 * Validates the core's status string at the trust boundary. An unrecognised value is
 * surfaced as ERROR (never as success) and logged so it can be added to CBS_API_STATUS.
 */
function resolveCoreStatus(rawStatus: string): ApiStatus {
  const parsed = apiStatusSchema.safeParse(rawStatus);
  if (parsed.success) return parsed.data;
  coreLogger.error(`Core returned unrecognised status "${rawStatus}"`);
  return CBS_API_STATUS.ERROR;
}

/**
 * Dispatches a CBS envelope to the service named by `servicePath` (`default` = the core) as a REST
 * `{ context, data }` request to its base URL + `/transaction`, with the core login token. The reply
 * comes back as an `ApiResponse` with no `null` left, its `data` flat (`flattenCoreData`) and its
 * status checked; the core's `statusCode` is kept as it is, so a 401 still ends the session. An
 * unregistered service fails with 503 and is never sent to the core. Offline (`DATA_SOURCE=static`)
 * the mock core answers for every service.
 */
export async function dispatch(envelope: CoreEnvelope, token: string): Promise<ApiResponse> {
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
    return failResponse(
      envelope,
      UPSTREAM_STATUS.UNAVAILABLE,
      `Service "${name}" is not available`,
    );
  }

  try {
    coreLogger.debug(`→ ${service.name} ${request}`, envelope);
    const reply = await sendToCore(
      CbsCorePath.TRANSACTION,
      toCoreRequest(envelope),
      token,
      service,
    );
    const res: ApiResponse = {
      status: resolveCoreStatus(reply.status),
      statusCode: reply.statusCode,
      idempotencyKey: reply.idempotencyKey ?? "",
      message: reply.message ?? "",
      data: flattenCoreData(reply.data ?? null),
      errors: reply.errors ?? [],
      timestamp: reply.timestamp,
    };

    // Surface backend-side failures with the request that triggered them, since the host often
    // returns ERROR with an empty message on unhandled exceptions. The record's `data` stays out
    // of the log: it holds customer details.
    if (res.status !== CBS_API_STATUS.SUCCESS) {
      coreLogger.warn(`← ${reply.status} ${res.statusCode} for ${request}`, {
        recordId: envelope.recordId,
        message: res.message,
        errors: res.errors,
      });
    }

    return res;
  } catch (error: unknown) {
    if (error instanceof RestTransportError) {
      coreLogger.error(error.message, {
        requestType: envelope.requestType,
        controlName: envelope.controlName,
      });
      return failResponse(envelope, error.status, error.message);
    }
    coreLogger.error(`Calling service "${service.name}" failed for ${request}`, error);
    return failResponse(envelope, 500, `Service "${service.name}" could not be called`);
  }
}
