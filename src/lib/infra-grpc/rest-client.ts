import "server-only";

import { serverConfig } from "@/lib/core-config/server";
import { type CoreReply, coreReplySchema, type LoginInput } from "@/lib/data-schemas";
import { CbsCorePath } from "@/types";
import type { GrpcRequest, GrpcResponse } from "./generated/service";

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
export const UPSTREAM_STATUS = { BAD_GATEWAY: 502, UNAVAILABLE: 503, TIMEOUT: 504 } as const;

const asString = (v: unknown): string => (typeof v === "string" ? v : "");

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

const CORE_NAME = "The core";

/**
 * `POST {CORE_URL}{path}` with the bearer token and the `CORE_TIMEOUT_MS` deadline. The reply must
 * be the core's envelope, else a 502.
 */
async function sendToCore(path: CbsCorePath, body: unknown, token: string): Promise<CoreReply> {
  const { url, timeoutMs } = serverConfig.core;
  const posted = await postJson(CORE_NAME, `${url}${path}`, body, token, timeoutMs);
  const reply = coreReplySchema.safeParse(posted.json);
  if (!reply.success) {
    throw new RestTransportError(
      `${CORE_NAME} returned HTTP ${posted.httpStatus} without a CBS response`,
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
 * Sends the same flat request the core receives over gRPC (plus `servicePath`) as a JSON POST to
 * the service's endpoint URL, with the core login token as `Authorization: Bearer` and the
 * `GRPC_TIMEOUT_MS` deadline. The reply must be the CBS envelope (`status`, `statusCode`, `data`…).
 */
export async function restProcess(
  url: string,
  body: GrpcRequest & { readonly servicePath: string },
  token: string,
): Promise<GrpcResponse> {
  const name = `Service "${body.servicePath}"`;
  const posted = await postJson(name, url, body, token, serverConfig.grpc.timeoutMs);
  const { httpStatus } = posted;
  const json = posted.json as Record<string, unknown> | null;
  if (!json || typeof json.status !== "string") {
    throw new RestTransportError(
      `${name} returned HTTP ${httpStatus} without a CBS response`,
      UPSTREAM_STATUS.BAD_GATEWAY,
    );
  }

  const data = json.data;
  return {
    status: json.status,
    statusCode: typeof json.statusCode === "number" ? json.statusCode : httpStatus,
    idempotencyKey: asString(json.idempotencyKey),
    message: asString(json.message),
    data: data && typeof data === "object" ? (data as GrpcResponse["data"]) : undefined,
    errors: Array.isArray(json.errors) ? json.errors.map(String) : [],
    timestamp: asString(json.timestamp),
  };
}
