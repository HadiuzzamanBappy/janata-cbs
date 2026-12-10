import { CBS_API_STATUS, type CoreReply } from "@/lib/data-schemas";

/** Statuses the mock answers with, as the core sends them. */
export const MOCK_STATUS = {
  BAD_REQUEST: 400,
  UNAUTHORIZED: 401,
  NOT_FOUND: 404,
  CONFLICT: 409,
} as const;

/** A `SUCCESS` reply in the core's REST envelope; a write echoes its idempotency key. */
export function coreSuccess(data: unknown, message: string, idempotencyKey?: string): CoreReply {
  return {
    status: CBS_API_STATUS.SUCCESS,
    statusCode: 200,
    idempotencyKey: idempotencyKey ?? null,
    message,
    data,
    errors: [],
    timestamp: new Date().toISOString(),
  };
}

/** A refused request (`FAIL`), or `RECORD_NOT_FOUND` for a 404, as the core sends them. */
export function coreFail(statusCode: number, message: string): CoreReply {
  return {
    status:
      statusCode === MOCK_STATUS.NOT_FOUND ? CBS_API_STATUS.RECORD_NOT_FOUND : CBS_API_STATUS.FAIL,
    statusCode,
    idempotencyKey: null,
    message,
    data: null,
    errors: [message],
    timestamp: new Date().toISOString(),
  };
}
