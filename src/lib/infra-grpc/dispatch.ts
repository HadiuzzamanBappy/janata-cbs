import "server-only";

import { mockDispatch } from "@mock/core";
import { resolveService, SERVICES, serviceNameOf } from "@/lib/core-config/server";
import { logger } from "@/lib/core-logger";
import {
  type ApiResponse,
  type ApiStatus,
  apiStatusSchema,
  CBS_API_STATUS,
  type GrpcEnvelope,
} from "@/lib/data-schemas";
import { isStaticMode } from "./client";
import { RestTransportError, restProcess, UPSTREAM_STATUS } from "./rest-client";

const grpcLogger = logger.withContext("GRPC");

if (!isStaticMode()) {
  grpcLogger.info(
    `Services: ${[...SERVICES.values()].map((s) => `${s.name} → ${s.address}`).join(", ")}`,
  );
}

function failResponse(envelope: GrpcEnvelope, statusCode: number, message: string): ApiResponse {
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
  grpcLogger.error(`Core returned unrecognised status "${rawStatus}"`);
  return CBS_API_STATUS.ERROR;
}

/**
 * Dispatches a CBS envelope to the service named by `servicePath` (empty = the core) as a REST
 * `{ context, data }` request to its base URL + `/transaction`, or to mockDispatch when
 * DATA_SOURCE is "static". The reply comes back flat. An unregistered service fails with 503
 * and is never sent to the core.
 */
export async function dispatch(envelope: GrpcEnvelope, token: string): Promise<ApiResponse> {
  if (isStaticMode()) {
    return mockDispatch(envelope);
  }

  const service = resolveService(envelope.servicePath);
  const request = `${envelope.requestType} ${envelope.recordFunction} ${envelope.controlName}`;
  if (!service) {
    const name = serviceNameOf(envelope.servicePath);
    grpcLogger.error(`No route for service "${name}": set SERVICE_${name.toUpperCase()}_URL`, {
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
    grpcLogger.debug(`→ ${service.name} ${request}`, envelope);
    const res = await restProcess(service.address, envelope, token);
    const status = resolveCoreStatus(res.status);

    // Surface backend-side failures with the exact request that triggered them,
    // since the host often returns ERROR with an empty message on unhandled exceptions.
    if (status !== CBS_API_STATUS.SUCCESS) {
      grpcLogger.warn(`← ${res.status} ${res.statusCode} for ${request}`, {
        request: envelope,
        response: res,
      });
    }

    return { ...res, status };
  } catch (error: unknown) {
    if (error instanceof RestTransportError) {
      grpcLogger.error(error.message, {
        requestType: envelope.requestType,
        controlName: envelope.controlName,
      });
      return failResponse(envelope, error.status, error.message);
    }
    grpcLogger.error(`Calling service "${service.name}" failed for ${request}`, error);
    return failResponse(envelope, 500, `Service "${service.name}" could not be called`);
  }
}
