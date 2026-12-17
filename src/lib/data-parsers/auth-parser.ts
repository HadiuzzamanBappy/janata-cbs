import { type CurrentUser, coreLoginDataSchema } from "@/lib/data-schemas";
import { DEFAULT_ACCESSIBILITY } from "@/types";

export interface ParsedUserAuthResult {
  currUser: CurrentUser;
  token: string;
}

/** The core answered the login but refuses the user (not authenticated, or inactive): a 403. */
export class LoginRefusedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LoginRefusedError";
  }
}

/** A positive timeout in whole minutes, or undefined so `NEXT_PUBLIC_LOGOUT_TIME` applies. */
function idleTimeoutOf(minutes: number | null | undefined): number | undefined {
  return minutes && minutes > 0 ? Math.max(1, Math.floor(minutes)) : undefined;
}

/**
 * Maps the `data` of the REST core's login reply to the session user. Throws a `ZodError` when
 * the reply lacks a required field (the core's fault, a 502) and `LoginRefusedError` when the core
 * refuses the user. The login defaults live here only: a missing `initLogin` is `false`, a
 * missing `commandLine` is `true`, a missing name, date or role is empty, and a value the core
 * sends is kept. The REST core sends neither `initLogin` nor `commandLine` yet, so today every
 * user gets those two defaults. The login reply has no branch name: it stays empty until a
 * branch switch reads it from the core.
 */
export function parseAuthWirePayload(data: unknown): ParsedUserAuthResult {
  const login = coreLoginDataSchema.parse(data);
  if (!login.authenticated) throw new LoginRefusedError("The core did not authenticate this user");
  if (!login.userActivity.isActive) throw new LoginRefusedError("User is inactive");

  const { user } = login;
  const currUser: CurrentUser = {
    userId: login.userId,
    fullName: user.userName ?? "",
    branchCode: user.branchCode,
    branchName: "",
    txnDate: user.txnDate ?? "",
    userRole: user.roleId ? [user.roleId] : [],
    accessibility: [...DEFAULT_ACCESSIBILITY],
    commandLine: user.commandLine ?? true,
    initLogin: user.initLogin ?? false,
    idleTimeoutMinutes: idleTimeoutOf(user.timeOutMinutes),
  };

  return { currUser, token: login.jwtToken };
}
