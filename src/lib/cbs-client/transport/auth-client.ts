import { clientConfig } from "@/lib/core-config";
import type { ChangePasswordInput, CoreReply, CurrentUser, LoginInput } from "@/lib/data-schemas";
import { readReply } from "./response-handler";

/** POSTs JSON to a BFF route; a reply that isn't an envelope (a gateway error page) is `FIVEZ3`. */
async function postJson<T>(url: string, body?: unknown): Promise<CoreReply<T>> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return readReply<T>(res);
}

/**
 * Standardized client-side auth & session transport facade.
 * Encapsulates all calls to `/api/login`, `/api/change-password`, `/api/session` and `/api/logout`.
 */
export const cbsAuth = {
  /** Authenticates credentials via `/api/login`. */
  login(credentials: LoginInput): Promise<CoreReply<CurrentUser>> {
    return postJson(clientConfig.routes.api.login, credentials);
  },

  /** Changes the signed-in user's password via `/api/change-password`. */
  changePassword(input: ChangePasswordInput): Promise<CoreReply> {
    return postJson(clientConfig.routes.api.changePassword, input);
  },

  /**
   * Hydrates active user profile from `/api/session`.
   */
  async getSession(): Promise<CoreReply<CurrentUser>> {
    return readReply(await fetch(clientConfig.routes.api.session));
  },

  /**
   * Switches the session branch via `/api/session`; the server validates the code against the core.
   */
  updateBranch(branchCode: string): Promise<CoreReply<unknown>> {
    return postJson(clientConfig.routes.api.session, { branchCode });
  },

  /**
   * Invalidates server session and clears session cookies via `/api/logout`.
   */
  logout(): Promise<CoreReply<unknown>> {
    return postJson(clientConfig.routes.api.logout);
  },
} as const;
