import "server-only";

import { status as grpcStatus, type ServiceError } from "@grpc/grpc-js";
import { serverConfig } from "@/lib/core-config/server";

/**
 * Single source of truth for static mock vs live runtime mode.
 */
export const isStaticMode = (): boolean => serverConfig.dataSource === "static";

/* -------------------------------------------------------------------------- */
/* Status & Error Mapping                                                     */
/* -------------------------------------------------------------------------- */

const GRPC_TO_HTTP_STATUS: Record<number, number> = {
  [grpcStatus.OK]: 200,
  [grpcStatus.CANCELLED]: 499,
  [grpcStatus.INVALID_ARGUMENT]: 400,
  [grpcStatus.UNAUTHENTICATED]: 401,
  [grpcStatus.PERMISSION_DENIED]: 403,
  [grpcStatus.NOT_FOUND]: 404,
  [grpcStatus.ALREADY_EXISTS]: 409,
  [grpcStatus.RESOURCE_EXHAUSTED]: 429,
  [grpcStatus.FAILED_PRECONDITION]: 412,
  [grpcStatus.ABORTED]: 409,
  [grpcStatus.OUT_OF_RANGE]: 400,
  [grpcStatus.UNIMPLEMENTED]: 501,
  [grpcStatus.INTERNAL]: 500,
  [grpcStatus.DATA_LOSS]: 500,
  [grpcStatus.DEADLINE_EXCEEDED]: 504,
  [grpcStatus.UNAVAILABLE]: 503,
};

/**
 * Maps a gRPC status code and service error to standard HTTP status codes.
 */
export function grpcStatusToHttp(err: unknown): {
  status: number;
  message: string;
} {
  const e = err as ServiceError;
  return {
    status: GRPC_TO_HTTP_STATUS[e?.code ?? grpcStatus.UNKNOWN] ?? 500,
    message: e?.details || e?.message || "gRPC service invocation failed",
  };
}
