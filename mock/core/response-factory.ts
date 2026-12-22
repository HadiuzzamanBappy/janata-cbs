import type { CoreWireReply } from "@/lib/data-schemas";
import { CoreResponseStatus, CoreStatus } from "@/types";

/** The message of every reply the core completes (`rest/*.json`). */
export const DONE_MESSAGE = "Transaction completed successfully.";

/** A `SUCCESS` reply (`TWOZ0`) as the core sends it; a write echoes its idempotency key. */
export function coreSuccess(
  data: unknown,
  message = DONE_MESSAGE,
  idempotencyKey?: string,
): CoreWireReply {
  return {
    status: CoreResponseStatus.SUCCESS,
    statusCode: CoreStatus.TWOZ0.code,
    idempotencyKey: idempotencyKey ?? null,
    message,
    data,
    timestamp: new Date().toISOString(),
  };
}

/**
 * A refusal as the core sends it: `FAILED`, the row's code, `data: null`, and one error named by
 * the row whose `message` is an exception text, as the core's stack traces are.
 */
export function coreFail(status: CoreStatus, message: string): CoreWireReply {
  return {
    status: CoreResponseStatus.FAILED,
    statusCode: status.code,
    idempotencyKey: null,
    message,
    data: null,
    errors: [
      { code: status.name, field: null, message: `com.jb.finx.mock.MockCoreException: ${message}` },
    ],
    timestamp: new Date().toISOString(),
  };
}
