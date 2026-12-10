import "server-only";

import { SC_BRANCH, SC_USER } from "@mock/db";
import { todayIso } from "@/lib/core-utils";
import type { CoreReply } from "@/lib/data-schemas";
import { coreFail, coreSuccess, MOCK_STATUS } from "../response-factory";

/** `userStatus` of an active user in SC_USER. */
const ACTIVE_USER = 1;

/** Idle timeout every mock user gets, in minutes (the core sends it per user). */
const MOCK_TIMEOUT_MINUTES = 15;

/**
 * `POST /auth/login` against SC_USER: `{ username, password }`, the sign-on name as the table key.
 * Answers the core's REST login reply (`rest/login.json`): `data.userId` is the user ID the session
 * uses, `user.signOnName` the name typed, `jwtToken` the bearer token.
 */
export function handleLogin(body: unknown): CoreReply {
  const { username, password } = (body ?? {}) as { username?: unknown; password?: unknown };
  const signOnName = typeof username === "string" ? username.trim().toUpperCase() : "";
  const user = signOnName ? SC_USER[signOnName] : undefined;
  if (!user?.password || user.password !== password) {
    return coreFail(MOCK_STATUS.UNAUTHORIZED, "Invalid credentials");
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
      jwtToken: `mock-token-${user.userId}`,
    },
    "User authenticated successfully",
  );
}

/** `POST /auth/logout`: always succeeds, as the core's `rest/logout.json`. */
export function handleLogout(): CoreReply {
  return coreSuccess({ loggedOut: true }, "Logout successful.");
}
