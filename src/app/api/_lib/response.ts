import { type NextRequest, NextResponse } from "next/server";
import type { ZodType } from "zod";
import { type ApiResponse, CBS_API_STATUS } from "@/lib/data-schemas";

function createApiResponse<T>(
  body: ApiResponse<T>,
  statusCode: number,
  headers?: Record<string, string>,
): NextResponse<ApiResponse<T>> {
  return NextResponse.json(body, { status: statusCode, headers });
}

export function apiSuccess<T>(
  data?: T,
  message?: string,
  statusCode = 200,
): NextResponse<ApiResponse<T>> {
  return createApiResponse(
    {
      status: CBS_API_STATUS.SUCCESS,
      statusCode,
      message,
      data,
      timestamp: new Date().toISOString(),
    },
    statusCode,
  );
}

/** 429 for a rate-limited action, with `Retry-After` so clients know when to retry. */
export function apiTooManyRequests(what: string, resetSec: number): NextResponse<ApiResponse> {
  return apiFail(`Too many ${what}. Try again in ${resetSec}s.`, 429, undefined, {
    "Retry-After": String(resetSec),
  });
}

/**
 * The HTTP status a failure is sent with. The core's code is kept when it is a real error status
 * (400–599); anything else (0, 200, a business code like 1001) would make the response throw or
 * read as success, so it becomes 502 for an ERROR and 400 for any other failure.
 */
export function failureHttpStatus(statusCode: number | undefined, status?: string): number {
  if (statusCode !== undefined && Number.isInteger(statusCode)) {
    if (statusCode >= 400 && statusCode <= 599) return statusCode;
  }
  return status === CBS_API_STATUS.ERROR ? 502 : 400;
}

export function apiFail(
  message: string,
  statusCode = 400,
  errors?: readonly string[],
  headers?: Record<string, string>,
): NextResponse<ApiResponse> {
  const httpStatus = failureHttpStatus(statusCode);
  return createApiResponse(
    {
      status: CBS_API_STATUS.FAIL,
      statusCode: httpStatus,
      message,
      errors: errors ?? [message],
      timestamp: new Date().toISOString(),
    },
    httpStatus,
    headers,
  );
}

export function apiError(
  _err: unknown,
  fallbackMessage = "Internal Server Error",
  statusCode = 500,
): NextResponse<ApiResponse> {
  const httpStatus = failureHttpStatus(statusCode, CBS_API_STATUS.ERROR);
  return createApiResponse(
    {
      status: CBS_API_STATUS.ERROR,
      statusCode: httpStatus,
      message: fallbackMessage,
      errors: [fallbackMessage],
      timestamp: new Date().toISOString(),
    },
    httpStatus,
  );
}

export type ParsedBody<T> =
  | { readonly ok: true; readonly data: T }
  | { readonly ok: false; readonly response: NextResponse<ApiResponse> };

/**
 * Reads a route's JSON body and checks it with `schema`. A body that isn't JSON is a 400, never a
 * 500, and a failed check is a 400 listing every issue.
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
    return { ok: false, response: apiFail("Invalid JSON request body", 400) };
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      response: apiFail(
        parsed.error.issues[0]?.message || fallbackMessage,
        400,
        parsed.error.issues.map((i) => i.message),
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
