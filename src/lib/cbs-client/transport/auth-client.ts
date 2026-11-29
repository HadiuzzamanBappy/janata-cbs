import { clientConfig } from "@/lib/core-config";
import type { ApiResponse, ChangePasswordInput, CurrentUser, LoginInput } from "@/lib/data-schemas";
import { readApiResponse } from "./response-handler";

/** POSTs JSON to a BFF route; a non-JSON reply (e.g. a gateway error page) becomes an ERROR envelope. */
async function postJson<T>(url: string, body?: unknown): Promise<ApiResponse<T>> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return readApiResponse<T>(res);
}

/**
 * Standardized client-side auth & session transport facade.
 * Encapsulates all calls to `/api/login`, `/api/change-password`, `/api/session` and `/api/logout`.
 */
export const cbsAuth = {
  /** Authenticates credentials via `/api/login`. */
  login(credentials: LoginInput): Promise<ApiResponse<CurrentUser>> {
    return postJson(clientConfig.routes.api.login, credentials);
  },

  /** Changes the signed-in user's password via `/api/change-password`. */
  changePassword(input: ChangePasswordInput): Promise<ApiResponse> {
    return postJson(clientConfig.routes.api.changePassword, input);
  },

  /**
   * Hydrates active user profile from `/api/session`.
   */
  async getSession(): Promise<ApiResponse<CurrentUser>> {
    return readApiResponse(await fetch(clientConfig.routes.api.session));
  },

  /**
   * Switches the session branch via `/api/session`; the server validates the code against the core.
   */
  updateBranch(branchCode: string): Promise<ApiResponse<unknown>> {
    return postJson(clientConfig.routes.api.session, { branchCode });
  },

  /**
   * Invalidates server session and clears session cookies via `/api/logout`.
   */
  logout(): Promise<ApiResponse<unknown>> {
    return postJson(clientConfig.routes.api.logout);
  },
} as const;
