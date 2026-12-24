import { serverConfig } from "@/lib/core-config/server";
import { nowIsoDateTime } from "@/lib/core-utils";
import { type CbsWirePayload, type CoreRequest, DEFAULT_SERVICE } from "@/lib/data-schemas";
import type { SessionData } from "@/lib/infra-redis";
import { isCbsMutationRequest } from "@/types";

/** What a route asks the core for: the browser's checked request, or one a route builds itself. */
type RequestedCall = {
  readonly context: Pick<CbsWirePayload["context"], "requestType" | "recordFunction"> &
    Partial<CbsWirePayload["context"]>;
  readonly data: Record<string, unknown>;
};

/**
 * The request a BFF route sends to the core: the call as asked, with the user and branch from the
 * server session, the channel from config, the operator's address (`ip`) and the time the BFF
 * received it (bank time, ISO 8601 with offset). Nothing of these comes from the browser. The
 * idempotency key goes only on a write (`PUT`, `DEL`, `REV`). With no `authLevel` the core uses the
 * model's own; `resolveAuthLevel` adds a form's.
 */
export function buildCoreRequest(
  session: SessionData,
  { context, data }: RequestedCall,
  clientIp: string,
): CoreRequest {
  const idempotencyKey = isCbsMutationRequest(context.requestType)
    ? context.idempotencyKey
    : undefined;
  return {
    context: {
      controlName: context.controlName ?? "",
      servicePath: context.servicePath ?? DEFAULT_SERVICE,
      requestType: context.requestType,
      recordFunction: context.recordFunction,
      userId: session.userId,
      branchCode: session.currUser.branchCode,
      ...(context.authLevel === undefined ? {} : { authLevel: context.authLevel }),
      ...(context.association ? { association: context.association } : {}),
      channel: serverConfig.core.channel,
      dateTime: nowIsoDateTime(),
      ip: clientIp,
      ...(idempotencyKey ? { idempotencyKey } : {}),
    },
    data,
  };
}
