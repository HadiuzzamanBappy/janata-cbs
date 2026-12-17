import { serverConfig } from "@/lib/core-config/server";
import { nowIsoDateTime } from "@/lib/core-utils";
import { type CbsWirePayload, type CoreEnvelope, DEFAULT_SERVICE } from "@/lib/data-schemas";
import type { SessionData } from "@/lib/infra-redis";

type EnvelopeRequest = Pick<CbsWirePayload, "requestType" | "recordFunction"> &
  Partial<CbsWirePayload>;

/**
 * Builds the core envelope for a BFF route. Branch, user and channel always come from the
 * server session and config, never from the browser; `clientIp` is the operator's address and
 * `dateTime` the time the BFF received the request (bank time, ISO 8601 with offset).
 */
export function buildCoreEnvelope(
  session: SessionData,
  body: EnvelopeRequest,
  clientIp: string,
): CoreEnvelope {
  return {
    servicePath: body.servicePath ?? DEFAULT_SERVICE,
    requestType: body.requestType,
    controlName: body.controlName ?? "",
    branchCode: session.currUser.branchCode,
    recordFunction: body.recordFunction,
    recordId: body.recordId ?? "",
    authLevel: body.authLevel ?? 1,
    idempotencyKey: body.idempotencyKey,
    userId: session.userId,
    channel: serverConfig.core.channel,
    clientIp,
    dateTime: nowIsoDateTime(),
    data: body.data ?? {},
  };
}
