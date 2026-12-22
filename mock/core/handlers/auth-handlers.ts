import "server-only";

import { SC_BRANCH, SC_USER } from "@mock/db";
import { todayIso } from "@/lib/core-utils";
import type { CoreWireReply } from "@/lib/data-schemas";
import { CoreStatus } from "@/types";
import { coreFail, coreSuccess } from "../response-factory";

/** `userStatus` of an active user in SC_USER. */
const ACTIVE_USER = 1;

/** Idle timeout every mock user gets, in minutes (the core sends it per user). */
const MOCK_TIMEOUT_MINUTES = 15;

/** The bearer token a login issues: this prefix and the user ID. */
const TOKEN_PREFIX = "mock-token-";

/**
 * The core's refusal of a request's bearer token, or `null` when the login issued it: no token is
 * `FOURZ6` (bad authorization header), one the login didn't issue `FOURZ4` (token not valid).
 */
export function refuseToken(token: string): CoreWireReply | null {
  if (!token) return coreFail(CoreStatus.FOURZ6, "Authorization header is missing");
  if (!token.startsWith(TOKEN_PREFIX)) return coreFail(CoreStatus.FOURZ4, "Token is not valid");
  return null;
}

/**
 * `POST /auth/login` against SC_USER: `{ username, password }`, the sign-on name as the table key.
 * Answers the core's REST login reply (`rest/login.json`): `data.userId` is the user ID the session
 * uses, `user.signOnName` the name typed, `jwtToken` the bearer token.
 */
export function handleLogin(body: unknown): CoreWireReply {
  const { username, password } = (body ?? {}) as { username?: unknown; password?: unknown };
  const signOnName = typeof username === "string" ? username.trim().toUpperCase() : "";
  const user = signOnName ? SC_USER[signOnName] : undefined;
  if (!user?.password || user.password !== password) {
    return coreFail(CoreStatus.FOURZ1, "Username or Password doesn't match!");
  }

  const branch = SC_BRANCH[user.branchCode];
  return coreSuccess(
    {
      userId: user.userId,
      user: {
        userName: user.fullName,
        signOnName,
        branchCode: user.branchCode,
        txnDate: branch?.currTxnDate || todayIso(),
        timeOutMinutes: MOCK_TIMEOUT_MINUTES,
        roleId: user.userRole[0] ?? null,
        initLogin: Boolean(user.initLogin),
        commandLine: user.commandLine,
      },
      userActivity: { isActive: user.userStatus === ACTIVE_USER },
      authenticated: true,
      jwtToken: `${TOKEN_PREFIX}${user.userId}`,
    },
    "",
  );
}

/** `POST /auth/logout` with a valid token: succeeds, as the core's `rest/logout.json`. */
export function handleLogout(): CoreWireReply {
  return coreSuccess({ loggedOut: true }, "Logout successful.");
}
