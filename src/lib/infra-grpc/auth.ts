import "server-only";

import { ZodError } from "zod";
import { serverConfig } from "@/lib/core-config/server";
import { logger } from "@/lib/core-logger";
import { type ParsedUserAuthResult, parseAuthWirePayload } from "@/lib/data-parsers";
import { type CurrentUser, isApiSuccess, type LoginInput } from "@/lib/data-schemas";
import { createSession, destroySession } from "@/lib/infra-redis";
import { grpcStatusToHttp, loginProcess } from "./client";
import type { GrpcResponse } from "./generated/service";

const log = logger.withContext("AUTH_SERVICE");

export interface LoginResult {
  success: boolean;
  user?: CurrentUser;
  error?: string;
  statusCode?: number;
  errors?: string[];
}

/**
 * Universal authentication service for CBS core login and session creation.
 */
export async function loginUser(input: LoginInput): Promise<LoginResult> {
  let res: GrpcResponse;
  try {
    log.info(`Attempting login for user "${input.username}"`);
    res = await loginProcess({
      clientId: serverConfig.grpc.clientId,
      username: input.username,
      password: input.password,
    });
  } catch (err: unknown) {
    log.error(`Login process error for user "${input.username}"`, err);
    const { status, message } = grpcStatusToHttp(err);
    return {
      success: false,
      error: message,
      errors: [message],
      statusCode: status,
    };
  }

  if (!isApiSuccess(res) || (res.statusCode !== 200 && res.statusCode !== 0)) {
    const failureStatus = res.statusCode && res.statusCode !== 200 ? res.statusCode : 401;
    log.warn(
      `Login failed for user "${input.username}" (${failureStatus}): ${res.message || "Invalid credentials"}`,
    );
    return {
      success: false,
      error: res.message || "Invalid credentials",
      errors: res.errors,
      statusCode: failureStatus,
    };
  }

  // Strict Invariant: a bearer token and a valid user (non-empty userId & branchCode). The parser
  // validates the user and throws on a bad one; that is the core's fault, so it's a 502, not a 500.
  let parsed: ParsedUserAuthResult | undefined;
  let errorDetails: string[] = [];
  try {
    parsed = parseAuthWirePayload(res.data);
    if (!parsed.token) errorDetails = ["Core authentication response missing bearer token"];
  } catch (err: unknown) {
    errorDetails =
      err instanceof ZodError
        ? err.issues.map((issue) => issue.message)
        : ["Core authentication response could not be read"];
  }
  if (!parsed || errorDetails.length > 0) {
    log.error(`Login payload validation failed for "${input.username}"`, { errors: errorDetails });
    return {
      success: false,
      error: errorDetails[0],
      errors: errorDetails,
      statusCode: 502,
    };
  }

  const { currUser: validUser, token } = parsed;
  await createSession({ userId: validUser.userId, token, currUser: validUser });
  log.info(`User "${validUser.userId}" authenticated successfully. Session created.`);

  return { success: true, user: validUser, statusCode: 200 };
}

/**
 * Terminate active user session from Redis and cookies.
 */
export async function logoutUser(): Promise<void> {
  log.info("Terminating user session");
  await destroySession();
}
