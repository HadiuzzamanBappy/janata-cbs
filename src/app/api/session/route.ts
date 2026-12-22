import type { NextRequest, NextResponse } from "next/server";
import { logger } from "@/lib/core-logger";
import { readCoreRecord, toBranchItem } from "@/lib/data-parsers";
import { type CoreReply, isReplyDone, updateBranchSessionSchema } from "@/lib/data-schemas";
import { dispatch } from "@/lib/infra-core";
import {
  getFromSession,
  getSession,
  type SessionData,
  updateBranchCodeAndName,
} from "@/lib/infra-redis";
import { CbsControlTable, CbsRecordFunction, CbsRequestType, CoreStatus } from "@/types";
import { buildCoreRequest } from "../_lib/core-request";
import { getClientIp, parseJsonBody, sendDone, sendFailed } from "../_lib/response";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const sessionLogger = logger.withContext("SESSION_API");

/**
 * Hydrates active user teller profile from Redis session.
 */
export async function GET(): Promise<NextResponse<CoreReply>> {
  try {
    const currUser = await getFromSession("currUser");
    if (!currUser) return sendFailed(CoreStatus.FOURZ3, "No active session");
    return sendDone(currUser);
  } catch (error: unknown) {
    sessionLogger.error("GET /api/session failed", error);
    return sendFailed(CoreStatus.FIVEZ0, "Internal server error retrieving session");
  }
}

/**
 * Checks the branch at the core: `GET` + `S` on `BRANCH` with the code. Success means the branch
 * exists. Returns its name as the branch list reads it (`toBranchItem`), `""` when the record
 * gives none, or `null` when the core doesn't have the branch, so the session never holds a
 * branch the core doesn't know.
 */
async function resolveBranchName(
  session: SessionData,
  branchCode: string,
  clientIp: string,
): Promise<string | null> {
  const request = buildCoreRequest(
    session,
    {
      context: {
        requestType: CbsRequestType.GET,
        controlName: CbsControlTable.BRANCH,
        recordFunction: CbsRecordFunction.SEE,
      },
      data: { recordId: branchCode },
    },
    clientIp,
  );
  const res = await dispatch(request, session.token);
  const branch = isReplyDone(res) ? readCoreRecord(res.data) : undefined;
  return branch ? toBranchItem(branch).name : null;
}

/**
 * Updates the active user's branch in the server session.
 * Every proxied request takes its branch from this session, so the code is checked against the
 * core and the name comes from the core, never from the browser.
 */
export async function POST(req: NextRequest): Promise<NextResponse<CoreReply>> {
  try {
    const session = await getSession();
    if (!session) return sendFailed(CoreStatus.FOURZ3, "Session expired. Please sign in again.");
    if (session.currUser.initLogin) {
      return sendFailed(CoreStatus.FOURZ22, "Password change required before switching branch.");
    }

    const parsed = await parseJsonBody(
      req,
      updateBranchSessionSchema,
      "Invalid branch update parameters",
    );
    if (!parsed.ok) return parsed.response;

    const branchCode = parsed.data.branchCode;
    const branchName = await resolveBranchName(session, branchCode, getClientIp(req));
    if (branchName === null) {
      sessionLogger.warn(
        `Branch switch rejected for ${session.userId}: unknown branch ${branchCode}`,
      );
      return sendFailed(CoreStatus.FOURZ0, `Unknown branch: ${branchCode}`);
    }

    const updatedUser = await updateBranchCodeAndName(branchCode, branchName);
    if (!updatedUser) return sendFailed(CoreStatus.FIVEZ0, "Failed to update session branch");
    sessionLogger.info(`User ${session.userId} switched branch to ${branchCode}`);
    return sendDone(updatedUser, "Branch context updated successfully");
  } catch (error: unknown) {
    sessionLogger.error("POST /api/session failed", error);
    return sendFailed(CoreStatus.FIVEZ0, "Internal server error updating session");
  }
}
