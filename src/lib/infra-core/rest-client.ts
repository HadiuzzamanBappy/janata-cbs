import "server-only";

import { mockCore } from "@mock/core";
import { serverConfig } from "@/lib/core-config/server";
import { logger } from "@/lib/core-logger";
import {
  buildCoreReply,
  type CoreEnvelope,
  type CoreReply,
  coreReplySchema,
  DEFAULT_SERVICE,
  type LoginInput,
} from "@/lib/data-schemas";
import { CbsCorePath, CbsRecordFunction, CoreStatus, isCbsMutationRequest } from "@/types";

const transportLogger = logger.withContext("CORE");

/** Offline mode (`DATA_SOURCE=static`): the mock core answers instead of the core at `CORE_URL`. */
export const isStaticMode = (): boolean => serverConfig.dataSource === "static";

/** What a JSON POST answered: the HTTP status and the parsed body (`null` when it isn't JSON). */
interface PostedJson {
  readonly httpStatus: number;
  readonly json: unknown;
}

/** POSTs `body` as JSON with an optional bearer token and a deadline; throws when nothing answers. */
async function postJson(
  url: string,
  body: unknown,
  token: string,
  timeoutMs: number,
): Promise<PostedJson> {
  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
    cache: "no-store",
  });
  return { httpStatus: res.status, json: await res.json().catch(() => null) };
}

/** Where a call goes: a registered service (`resolveService`), its name and REST base URL. */
interface CoreTarget {
  readonly name: string;
  readonly address: string;
}

const CORE: CoreTarget = { name: DEFAULT_SERVICE, address: serverConfig.core.url };

/** The offline core's answer, as if it came over the wire (a copy, so no caller shares its tables). */
function postToMock(path: CbsCorePath, body: unknown, token: string): PostedJson {
  const { httpStatus, reply } = mockCore(path, structuredClone(body), token);
  return { httpStatus, json: structuredClone(reply) };
}

/**
 * The reply as it may travel on: each error's `message`, where the core puts a Java stack trace, is
 * logged at debug and dropped, so it never leaves the server. The top-level `message` stays.
 */
function withoutErrorDetails(name: string, reply: CoreReply): CoreReply {
  if (!reply.errors?.some((error) => error.message)) return reply;
  transportLogger.debug(`${name} error details`, {
    statusCode: reply.statusCode,
    errors: reply.errors,
  });
  return { ...reply, errors: reply.errors.map(({ code, field }) => ({ code, field })) };
}

/**
 * `POST {base URL}{path}` with the bearer token and the `CORE_TIMEOUT_MS` deadline: the one
 * function every call to the core or a microservice goes through, and the one offline / live
 * switch (`DATA_SOURCE=static` answers from `mockCore`). It always answers in the core's envelope:
 * a service that can't be reached or doesn't answer in time is `FIVEZ3`; an answer that isn't the
 * envelope is `FOURZ4` for a bare HTTP 401 (so the session ends), `FOURZ22` for a bare 403, else
 * `FIVEZ0`.
 */
export async function sendToCore(
  path: CbsCorePath,
  body: unknown,
  token: string,
  target: CoreTarget = CORE,
): Promise<CoreReply> {
  const { timeoutMs } = serverConfig.core;
  const name = target.name === DEFAULT_SERVICE ? "The core" : `Service "${target.name}"`;
  let posted: PostedJson;
  if (isStaticMode()) {
    posted = postToMock(path, body, token);
  } else {
    try {
      posted = await postJson(`${target.address}${path}`, body, token, timeoutMs);
    } catch (error) {
      const timedOut = error instanceof Error && error.name === "TimeoutError";
      return buildCoreReply(CoreStatus.FIVEZ3, {
        message: timedOut ? `${name} timed out after ${timeoutMs} ms` : `${name} is unreachable`,
      });
    }
  }

  const reply = coreReplySchema.safeParse(posted.json);
  if (reply.success) return withoutErrorDetails(name, reply.data);
  const { httpStatus } = posted;
  if (httpStatus === CoreStatus.FOURZ4.http) {
    return buildCoreReply(CoreStatus.FOURZ4, {
      message: `${name} refused the request as not signed in (HTTP ${httpStatus})`,
    });
  }
  if (httpStatus === CoreStatus.FOURZ22.http) {
    return buildCoreReply(CoreStatus.FOURZ22, {
      message: `${name} refused the request as not allowed (HTTP ${httpStatus})`,
    });
  }
  return buildCoreReply(CoreStatus.FIVEZ0, {
    message: `${name} returned HTTP ${httpStatus} without a CBS response`,
  });
}

/** Signs in at the core: `/auth/login` with `{ username, password }`, no bearer token. */
export function restLogin({ username, password }: LoginInput): Promise<CoreReply> {
  return sendToCore(CbsCorePath.LOGIN, { username, password }, "");
}

/** Signs out at the core: `/auth/logout` with an empty body and the session's bearer token. */
export function restLogout(token: string): Promise<CoreReply> {
  return sendToCore(CbsCorePath.LOGOUT, {}, token);
}

/**
 * The REST body's `data` for the record function sent:
 * - `L`: the payload's `queryData` (`listMode`, `idQuery`, `perPage`, `curPage`)
 * - `Q`: the search the proxy built, as it is
 * - `N`, `U`, `M` (save) and `H` (hold): the whole record, with `auditData` beside it, always
 *   sent (`{}` for a new record; the proxy keeps only `recCurrNumber` in it)
 * - `S`, `I`, `A`, `D`, `R` and `ID`: `{ recordId }` (`""` on a new ID with no candidate typed)
 */
function coreDataOf({ recordFunction, recordId, data }: CoreEnvelope): Record<string, unknown> {
  switch (recordFunction) {
    case CbsRecordFunction.LIST:
      return { queryData: data.queryData };
    case CbsRecordFunction.QUERY:
      return data;
    case CbsRecordFunction.INSERT_ONLY:
    case CbsRecordFunction.UPDATE:
    case CbsRecordFunction.UPSERT:
    case CbsRecordFunction.HOLD: {
      const { auditData, ...record } = data;
      return { recordId, record, auditData: auditData ?? {} };
    }
    default:
      return { recordId };
  }
}

/**
 * The REST request body, `{ context, data }`: the one place that knows its shape. `context` is
 * the same for every request; the idempotency key goes only on a write (`PUT`, `DEL`, `REV`).
 */
export function toCoreRequest(envelope: CoreEnvelope) {
  const idempotencyKey = isCbsMutationRequest(envelope.requestType)
    ? envelope.idempotencyKey
    : undefined;
  return {
    context: {
      controlName: envelope.controlName,
      servicePath: envelope.servicePath,
      requestType: envelope.requestType,
      recordFunction: envelope.recordFunction,
      userId: envelope.userId,
      branchCode: envelope.branchCode,
      authLevel: envelope.authLevel,
      channel: envelope.channel,
      dateTime: envelope.dateTime,
      ip: envelope.clientIp,
      ...(idempotencyKey ? { idempotencyKey } : {}),
    },
    data: coreDataOf(envelope),
  };
}
