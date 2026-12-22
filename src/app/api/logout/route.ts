import type { NextResponse } from "next/server";
import { logger } from "@/lib/core-logger";
import type { CoreReply } from "@/lib/data-schemas";
import { CoreStatus } from "@/types";
import { logoutUser } from "../_lib/auth";
import { sendDone, sendFailed } from "../_lib/response";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const logoutLogger = logger.withContext("LOGOUT_API");

export async function POST(): Promise<NextResponse<CoreReply>> {
  try {
    await logoutUser();
    logoutLogger.info("User logged out successfully");
    return sendDone(undefined, "Logged out successfully");
  } catch (err: unknown) {
    logoutLogger.error("POST /api/logout failed", err);
    return sendFailed(CoreStatus.FIVEZ0, "Failed to logout");
  }
}
