import "server-only";

import { mockCore } from "@mock/core";
import { serverConfig, serviceNameOf } from "@/lib/core-config/server";
import { flattenCoreData } from "@/lib/data-parsers";
import {
  type CoreEnvelope,
  type CoreReply,
  coreReplySchema,
  DEFAULT_SERVICE,
  type LoginInput,
} from "@/lib/data-schemas";
import { CbsCorePath, CbsRecordFunction, isCbsMutationRequest } from "@/types";

/** Offline mode (`DATA_SOURCE=static`): the mock core answers instead of the core at `CORE_URL`. */
export const isStaticMode = (): boolean => serverConfig.dataSource === "static";

/** A REST microservice that couldn't be reached or didn't answer with a CBS envelope. */
export class RestTransportError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "RestTransportError";
  }
}

/** HTTP status for a service the BFF couldn't get a CBS answer from. */
export const UPSTREAM_STATUS = {
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  BAD_GATEWAY: 502,
  UNAVAILABLE: 503,
  TIMEOUT: 504,
} as const;

/** What a JSON POST answered: the HTTP status and the parsed body (`null` when it isn't JSON). */
interface PostedJson {
  readonly httpStatus: number;
  readonly json: unknown;
}

/**
 * POSTs `body` as JSON with an optional bearer token and a deadline. A service that can't be
 * reached (503) or doesn't answer in time (504) throws `RestTransportError`; `name` labels it in
 * the message.
 */
async function postJson(
  name: string,
  url: string,
  body: unknown,
  token: string,
  timeoutMs: number,
): Promise<PostedJson> {
  let res: Response;
  try {
    res = await fetch(url, {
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
  } catch (error) {
    if (error instanceof Error && error.name === "TimeoutError") {
      throw new RestTransportError(
        `${name} timed out after ${timeoutMs} ms`,
        UPSTREAM_STATUS.TIMEOUT,
      );
    }
    throw new RestTransportError(`${name} is unreachable`, UPSTREAM_STATUS.UNAVAILABLE);
  }
  return { httpStatus: res.status, json: await res.json().catch(() => null) };
}

/** Where a call goes: the core at `CORE_URL`, or a microservice at its own base URL. */
interface CoreTarget {
  readonly name: string;
  readonly url: string;
}

const targetName = (service: string): string =>
  service === DEFAULT_SERVICE ? "The core" : `Service "${service}"`;

const CORE: CoreTarget = { name: targetName(DEFAULT_SERVICE), url: serverConfig.core.url };

/** The offline core's answer, as if it came over the wire (a copy, so no caller shares its tables). */
function postToMock(path: CbsCorePath, body: unknown): PostedJson {
  const reply = structuredClone(mockCore(path, structuredClone(body)));
  return { httpStatus: reply.statusCode, json: reply };
}

/**
 * `POST {base URL}{path}` with the bearer token and the `CORE_TIMEOUT_MS` deadline: the one
 * function every call to the core or a microservice goes through, and the one offline / live
 * switch (`DATA_SOURCE=static` answers from `mockCore`). The reply must be the core's envelope,
 * else a 502. A bare HTTP 401 or 403 keeps its status: on a 401 `/api/proxy` ends the session, so
 * the operator signs in again instead of keeping a token the core refuses.
 */
async function sendToCore(
  path: CbsCorePath,
  body: unknown,
  token: string,
  target: CoreTarget = CORE,
): Promise<CoreReply> {
  const { timeoutMs } = serverConfig.core;
  const posted = isStaticMode()
    ? postToMock(path, body)
    : await postJson(target.name, `${target.url}${path}`, body, token, timeoutMs);
  const reply = coreReplySchema.safeParse(posted.json);
  const { httpStatus } = posted;
  if (
    !reply.success &&
    (httpStatus === UPSTREAM_STATUS.UNAUTHORIZED || httpStatus === UPSTREAM_STATUS.FORBIDDEN)
  ) {
    const why = httpStatus === UPSTREAM_STATUS.UNAUTHORIZED ? "not signed in" : "not allowed";
    throw new RestTransportError(
      `${target.name} refused the request as ${why} (HTTP ${httpStatus})`,
      httpStatus,
    );
  }
  if (!reply.success) {
    throw new RestTransportError(
      `${target.name} returned HTTP ${posted.httpStatus} without a CBS response`,
      UPSTREAM_STATUS.BAD_GATEWAY,
    );
  }
  return reply.data;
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
function toCoreRequest(envelope: CoreEnvelope) {
  const idempotencyKey = isCbsMutationRequest(envelope.requestType)
    ? envelope.idempotencyKey
    : undefined;
  return {
    context: {
      controlName: envelope.controlName,
      servicePath: envelope.servicePath.trim() || DEFAULT_SERVICE,
      requestType: envelope.requestType,
      recordFunction: envelope.recordFunction,
      userId: envelope.userId,
      branchCode: envelope.branchCode,
      authLevel: envelope.authLevel,
      channel: envelope.channel,
      dateTime: envelope.dateTime ?? "",
      ip: envelope.clientIp ?? "",
      ...(idempotencyKey ? { idempotencyKey } : {}),
    },
    data: coreDataOf(envelope),
  };
}

/** A core or microservice reply with no `null` left and its `data` flat (`flattenCoreData`). */
export interface CoreTransactionReply {
  readonly status: string;
  readonly statusCode: number;
  readonly idempotencyKey: string;
  readonly message: string;
  readonly data: unknown;
  readonly errors: string[];
  readonly timestamp: string;
}

/**
 * Sends one request to `{baseUrl}/transaction` (the core's `CORE_URL` or a microservice's
 * `SERVICE_<NAME>_URL`) with the core login token. The core's `statusCode` is kept as it is, so a
 * 401 still ends the session.
 */
export async function restProcess(
  baseUrl: string,
  envelope: CoreEnvelope,
  token: string,
): Promise<CoreTransactionReply> {
  const target = { name: targetName(serviceNameOf(envelope.servicePath)), url: baseUrl };
  const reply = await sendToCore(CbsCorePath.TRANSACTION, toCoreRequest(envelope), token, target);
  return {
    status: reply.status,
    statusCode: reply.statusCode,
    idempotencyKey: reply.idempotencyKey ?? "",
    message: reply.message ?? "",
    data: flattenCoreData(reply.data ?? null),
    errors: reply.errors ?? [],
    timestamp: reply.timestamp,
  };
}
