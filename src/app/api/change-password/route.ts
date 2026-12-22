import type { NextResponse } from "next/server";
import type { CoreReply } from "@/lib/data-schemas";
import { getSession } from "@/lib/infra-redis";
import { CoreStatus } from "@/types";
import { sendFailed } from "../_lib/response";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Password change. The REST core doesn't offer one yet, so a signed-in user gets `FIVEZ3` (service
 * unavailable) and nothing is sent to the core. When the core adds it, this route validates
 * `changePasswordSchema`, rate-limits the attempts, calls the core, and lifts the first-login lock
 * (`initLogin`).
 */
export async function POST(): Promise<NextResponse<CoreReply>> {
  const session = await getSession();
  if (!session) return sendFailed(CoreStatus.FOURZ3, "Session expired. Please sign in again.");
  return sendFailed(CoreStatus.FIVEZ3, "Password change is not available yet");
}
