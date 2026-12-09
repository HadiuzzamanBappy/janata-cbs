import { serverConfig } from "@/lib/core-config/server";
import { nowIsoDateTime } from "@/lib/core-utils";
import { type CbsWirePayload, DEFAULT_SERVICE, type GrpcEnvelope } from "@/lib/data-schemas";
import type { SessionData } from "@/lib/infra-redis";

type EnvelopeRequest = Pick<CbsWirePayload, "requestType"> & Partial<CbsWirePayload>;

/**
 * Builds the core envelope for a BFF route. Branch, user and client identity always come from the
 * server session and config, never from the browser; `clientIp` is the operator's address and
 * `dateTime` the time the BFF received the request (bank time, ISO 8601 with offset).
 */
export function buildGrpcEnvelope(
  session: SessionData,
  body: EnvelopeRequest,
  clientIp: string,
): GrpcEnvelope {
  return {
    servicePath: body.servicePath || DEFAULT_SERVICE,
    requestType: body.requestType,
    controlName: body.controlName ?? "",
    branchCode: session.currUser.branchCode,
    recordFunction: body.recordFunction ?? "",
    recordId: body.recordId ?? "",
    authLevel: body.authLevel ?? 1,
    idempotencyKey: body.idempotencyKey,
    userId: session.userId,
    clientId: serverConfig.core.clientId,
    clientIp,
    dateTime: nowIsoDateTime(),
    data: body.data ?? {},
  };
}
