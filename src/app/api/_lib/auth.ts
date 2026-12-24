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
  isRecordMissing,
  isReplyDone,
  type LoginInput,
} from "@/lib/data-schemas";
import { restLogin, restLogout } from "@/lib/infra-core";
import { createSession, destroySession, getFromSession } from "@/lib/infra-redis";
import { CoreStatus } from "@/types";
import { failedReply } from "./response";

const log = logger.withContext("AUTH_SERVICE");

/** A sign-in: the user the session was created for, or the reply that refused it. */
export type LoginResult =
  | { readonly ok: true; readonly user: CurrentUser }
  | { readonly ok: false; readonly reply: CoreReply };

/**
 * Signs in at the core (`CORE_URL`, or the mock core with `DATA_SOURCE=static`) and creates the
 * session. An unknown user (the core's 413) and a wrong password get the very same `FOURZ1`, so the
 * answer never tells which user names exist; any other refusal is passed on as it came. A
 * user the core signs in but marks unauthenticated or inactive is `FOURZ19` (user disabled), and a
 * login reply without the user, branch or token is `FIVEZ0`, since that is the core's fault.
 */
export async function loginUser(input: LoginInput): Promise<LoginResult> {
  log.info(`Attempting login for user "${input.username}"`);
  const res = await restLogin(input);
  if (!isReplyDone(res)) {
    log.warn(`Login refused for user "${input.username}" (${res.statusCode}): ${res.message}`);
    const wrongCredentials = isRecordMissing(res) || res.statusCode === CoreStatus.FOURZ1.code;
    return {
      ok: false,
      reply: wrongCredentials ? failedReply(CoreStatus.FOURZ1, CoreStatus.FOURZ1.meaning) : res,
    };
  }

  let parsed: ParsedUserAuthResult;
  try {
    parsed = parseAuthWirePayload(res.data);
  } catch (err: unknown) {
    const refused = err instanceof LoginRefusedError;
    const details = refused
      ? [err.message]
      : err instanceof ZodError
        ? err.issues.map((issue) => issue.message)
        : ["Core authentication response could not be read"];
    log.error(`Login refused or unreadable for "${input.username}"`, { errors: details });
    const status = refused ? CoreStatus.FOURZ19 : CoreStatus.FIVEZ0;
    return { ok: false, reply: failedReply(status, details[0] ?? status.meaning, details) };
  }

  const { currUser: user, token } = parsed;
  await createSession({ userId: user.userId, token, currUser: user });
  log.info(`User "${user.userId}" authenticated successfully. Session created.`);
  return { ok: true, user };
}

/**
 * Signs the user out at the core with the session's token, then always ends the local session
 * (Redis and cookies): a core that is down or refuses never keeps the operator signed in here.
 */
export async function logoutUser(): Promise<void> {
  log.info("Terminating user session");
  const token = await getFromSession("token");
  if (token) {
    try {
      const res = await restLogout(token);
      if (!isReplyDone(res)) log.warn(`Core logout refused (${res.statusCode}): ${res.message}`);
    } catch (err) {
      log.warn("Core logout failed; ending the local session anyway", err);
    }
  }
  await destroySession();
}
