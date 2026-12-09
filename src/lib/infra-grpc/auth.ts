import "server-only";

import { ZodError } from "zod";
import { logger } from "@/lib/core-logger";
import {
  LoginRefusedError,
  type ParsedUserAuthResult,
  parseAuthWirePayload,
} from "@/lib/data-parsers";
import {
  type CoreReply,
  type CurrentUser,
  isApiSuccess,
  type LoginInput,
} from "@/lib/data-schemas";
import { createSession, destroySession } from "@/lib/infra-redis";
import { RestTransportError, restLogin } from "./rest-client";

const log = logger.withContext("AUTH_SERVICE");

export interface LoginResult {
  success: boolean;
  user?: CurrentUser;
  error?: string;
  statusCode?: number;
  errors?: string[];
}

/**
 * Universal authentication service for CBS core login and session creation. `restLogin` signs in
 * at the live core (`CORE_URL`) whatever `DATA_SOURCE` says.
 */
export async function loginUser(input: LoginInput): Promise<LoginResult> {
  let res: CoreReply;
  try {
    log.info(`Attempting login for user "${input.username}"`);
    res = await restLogin(input);
  } catch (err: unknown) {
    log.error(`Login process error for user "${input.username}"`, err);
    // Unreachable (503), timeout (504) or no CBS reply (502); anything else is a fault here
    const isTransport = err instanceof RestTransportError;
    const message = isTransport ? err.message : "Login could not be completed";
    return {
      success: false,
      error: message,
      errors: [message],
      statusCode: isTransport ? err.status : 500,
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
      errors: res.errors ?? undefined,
      statusCode: failureStatus,
    };
  }

  // The parser refuses an unauthenticated or inactive user (403) and throws on a reply without
  // userId, branchCode or token: that is the core's fault, so it's a 502, not a 500.
  let parsed: ParsedUserAuthResult | undefined;
  let errorDetails: string[] = [];
  let failureStatus = 502;
  try {
    parsed = parseAuthWirePayload(res.data);
  } catch (err: unknown) {
    if (err instanceof LoginRefusedError) {
      failureStatus = 403;
      errorDetails = [err.message];
    } else {
      errorDetails =
        err instanceof ZodError
          ? err.issues.map((issue) => issue.message)
          : ["Core authentication response could not be read"];
    }
  }
  if (!parsed) {
    log.error(`Login refused or unreadable for "${input.username}" (${failureStatus})`, {
      errors: errorDetails,
    });
    return {
      success: false,
      error: errorDetails[0],
      errors: errorDetails,
      statusCode: failureStatus,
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
