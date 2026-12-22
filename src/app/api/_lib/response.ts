import { type NextRequest, NextResponse } from "next/server";
import type { ZodType } from "zod";
import {
  buildCoreReply,
  type CoreError,
  type CoreReply,
  isRecordMissing,
} from "@/lib/data-schemas";
import { CoreOutcome, CoreStatus, coreOutcome, coreStatusOf } from "@/types";

/** The outcomes a request went through with, answered with HTTP 200. */
const WENT_THROUGH: ReadonlySet<CoreOutcome> = new Set([
  CoreOutcome.DONE,
  CoreOutcome.NEW_RECORD,
  CoreOutcome.IN_PROGRESS,
]);

/**
 * The HTTP status of a reply, from its outcome alone, whoever built it: 200 when the request went
 * through (done, a new record, still in progress), 401 when the session ended, else the HTTP
 * status of its code (400 for a code that isn't a row). The browser decides by the body's
 * `statusCode`; HTTP only carries the session's end and outages to the network layer.
 */
export function httpStatusOf(reply: Pick<CoreReply, "statusCode">): number {
  const outcome = coreOutcome(reply.statusCode);
  if (WENT_THROUGH.has(outcome)) return 200;
  if (outcome === CoreOutcome.SESSION_ENDED) return 401;
  return coreStatusOf(reply.statusCode)?.http ?? 400;
}

/** Sends a reply, the core's or one a route built, with its HTTP status (`httpStatusOf`). */
export function sendReply<T>(reply: CoreReply<T>): NextResponse<CoreReply<T>> {
  return NextResponse.json(reply, { status: httpStatusOf(reply) });
}

/** Sends `TWOZ0` with the route's data. */
export function sendDone<T>(data?: T, message?: string): NextResponse<CoreReply<T>> {
  return sendReply(buildCoreReply(CoreStatus.TWOZ0, { data, message }));
}

/**
 * A failure a route decided itself, under the core's code for it (`FOURZ0` invalid request,
 * `FOURZ3` session expired, `FOURZ22` not allowed, `FIVEZ0` internal error...); `details` lists
 * every issue found.
 */
export function failedReply(
  status: CoreStatus,
  message: string,
  details?: readonly string[],
): CoreReply {
  return buildCoreReply(status, {
    message,
    errors: details?.map((detail) => ({ code: status.name, message: detail })),
  });
}

/** Sends a failure a route decided itself (`failedReply`). */
export function sendFailed(
  status: CoreStatus,
  message: string,
  details?: readonly string[],
): NextResponse<CoreReply> {
  return sendReply(failedReply(status, message, details));
}

/**
 * The code a request is refused with when a read it needs failed: `FOURZ13` when the record is
 * missing, else the core's own code (`FIVEZ3` when it isn't a row), so a token the core refused
 * still ends the session. A read that went through without a readable record is `FIVEZ0`: a
 * refusal never carries a code that reads as done.
 */
export function failedReadStatus(reply: CoreReply): CoreStatus {
  if (isRecordMissing(reply)) return CoreStatus.FOURZ13;
  const status = coreStatusOf(reply.statusCode);
  if (!status) return CoreStatus.FIVEZ3;
  return WENT_THROUGH.has(coreOutcome(status.code)) ? CoreStatus.FIVEZ0 : status;
}

export type ParsedBody<T> =
  | { readonly ok: true; readonly data: T }
  | { readonly ok: false; readonly response: NextResponse<CoreReply> };

/**
 * Reads a route's JSON body and checks it with `schema`. A body that isn't JSON, or fails the
 * check, is `FOURZ0` (invalid request); a failed check has one error per issue naming its field.
 */
export async function parseJsonBody<T>(
  req: Request,
  schema: ZodType<T>,
  fallbackMessage: string,
): Promise<ParsedBody<T>> {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return { ok: false, response: sendFailed(CoreStatus.FOURZ0, "Invalid JSON request body") };
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const status = CoreStatus.FOURZ0;
    const errors: CoreError[] = parsed.error.issues.map((issue) => ({
      code: status.name,
      field: issue.path.join(".") || undefined,
      message: issue.message,
    }));
    return {
      ok: false,
      response: sendReply(
        buildCoreReply(status, {
          message: parsed.error.issues[0]?.message || fallbackMessage,
          errors,
        }),
      ),
    };
  }
  return { ok: true, data: parsed.data };
}

export function getClientIp(req: NextRequest): string {
  return (
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    req.headers.get("x-real-ip") ??
    "unknown"
  );
}
