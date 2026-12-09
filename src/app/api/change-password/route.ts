import type { NextResponse } from "next/server";
import type { ApiResponse } from "@/lib/data-schemas";
import { getSession } from "@/lib/infra-redis";
import { apiFail } from "../_lib/response";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Password change. The REST core doesn't offer one yet, so a signed-in user gets 501 and nothing
 * is sent to the core. When the core adds it, this route validates `changePasswordSchema`,
 * rate-limits the attempts, calls the core, and lifts the first-login lock (`initLogin`).
 */
export async function POST(): Promise<NextResponse<ApiResponse>> {
  const session = await getSession();
  if (!session) {
    return apiFail("Session expired. Please sign in again.", 401);
  }
  return apiFail("Password change is not available yet", 501);
}
