import type { NextRequest, NextResponse } from "next/server";
import { logger } from "@/lib/core-logger";
import { type CoreReply, loginSchema } from "@/lib/data-schemas";
import { clearRateLimit, rateLimit } from "@/lib/infra-redis";
import { CoreStatus } from "@/types";
import { loginUser } from "../_lib/auth";
import { getClientIp, parseJsonBody, sendDone, sendFailed, sendReply } from "../_lib/response";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const authLogger = logger.withContext("AUTH_API");

export async function POST(req: NextRequest): Promise<NextResponse<CoreReply>> {
  try {
    const parsed = await parseJsonBody(req, loginSchema, "Username and password are required");
    if (!parsed.ok) return parsed.response;

    const { username, password } = parsed.data;
    authLogger.info("Login attempt received", { username });

    // Rate limit per sign-on name. Not per IP: X-Forwarded-For is client-controlled, so an
    // IP-based key could be bypassed by sending a new fake IP on each attempt. IP is logged only.
    const ip = getClientIp(req);
    const limitKey = `login:${username.trim().toUpperCase()}`;
    const { allowed, resetSec } = await rateLimit(limitKey);
    if (!allowed) {
      authLogger.warn(`Rate limit exceeded for login: ${username}`, { ip, resetSec });
      // FOURZ19 (user disabled): the sign-on name is blocked until the window ends.
      return sendFailed(CoreStatus.FOURZ19, `Too many login attempts. Try again in ${resetSec}s.`);
    }

    const result = await loginUser({ username, password });
    if (!result.ok) {
      authLogger.warn(`Failed login for ${username}`, {
        statusCode: result.reply.statusCode,
        message: result.reply.message,
      });
      return sendReply(result.reply);
    }

    await clearRateLimit(limitKey);
    authLogger.info(`Successful login for ${username}`, {
      userId: result.user.userId,
      branchCode: result.user.branchCode,
      accessibility: result.user.accessibility,
    });

    return sendDone(result.user, "Logged in successfully");
  } catch (err: unknown) {
    authLogger.error("Internal login server error", err);
    return sendFailed(CoreStatus.FIVEZ0, "Internal login server error");
  }
}
