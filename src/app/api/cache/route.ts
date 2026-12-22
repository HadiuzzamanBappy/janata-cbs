import { timingSafeEqual } from "node:crypto";
import type { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { serverConfig } from "@/lib/core-config/server";
import { logger } from "@/lib/core-logger";
import type { CoreReply } from "@/lib/data-schemas";
import { invalidateCache } from "@/lib/infra-redis";
import { CoreStatus } from "@/types";
import { getClientIp, sendDone, sendFailed } from "../_lib/response";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const cacheLogger = logger.withContext("CACHE_API");

/**
 * Optional `?control=` filter: a screen / model ID prefix such as `ACCOUNT` (clears that ID's form,
 * model, inquiry and menu keys plus every user menu); omitted means every spec and menu key.
 */
const controlParamSchema = z.string().trim().min(1).max(64).optional();

export async function DELETE(request: NextRequest): Promise<NextResponse<CoreReply>> {
  try {
    // Disabled unless a token is configured; compared in constant time.
    const secret = serverConfig.redis.invalidateToken;
    if (!secret) {
      return sendFailed(
        CoreStatus.FOURZ22,
        "Cache invalidation endpoint is disabled (CACHE_INVALIDATE_TOKEN not set)",
      );
    }
    const expected = Buffer.from(secret);
    const provided = Buffer.from(request.headers.get("x-cache-token") ?? "");
    if (provided.length !== expected.length || !timingSafeEqual(provided, expected)) {
      return sendFailed(
        CoreStatus.FOURZ4,
        "Unauthorized: Invalid or missing cache invalidation token",
      );
    }

    const parsedControl = controlParamSchema.safeParse(
      request.nextUrl.searchParams.get("control") ?? undefined,
    );
    if (!parsedControl.success) {
      return sendFailed(CoreStatus.FOURZ0, "Invalid 'control' parameter");
    }
    const control = parsedControl.data;
    const removed = await invalidateCache(control);
    const clientIp = getClientIp(request);

    cacheLogger.info(
      `Invalidated ${removed} key(s) for pattern/control: "${control ?? "*"}" by [${clientIp}]`,
      { control: control ?? "*", removed, clientIp },
    );

    return sendDone(
      { removed, control: control ?? "*" },
      `Invalidated cache for: ${control ?? "*"}`,
    );
  } catch (err: unknown) {
    cacheLogger.error("DELETE /api/cache failed", err);
    return sendFailed(CoreStatus.FIVEZ0, "Cache invalidation failed");
  }
}
