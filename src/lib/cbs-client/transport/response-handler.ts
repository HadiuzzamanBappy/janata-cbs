import { type CbsNotification, notifyUser } from "@/lib/cbs-command";
import { buildCoreReply, type CoreReply, coreReplySchema, describeReply } from "@/lib/data-schemas";
import { CoreOutcome, CoreStatus, coreOutcome } from "@/types";

export interface ResponseHandlerOptions {
  readonly silent?: boolean;
  readonly successTitle?: string;
  readonly successMessage?: string;
  readonly errorMessage?: string;
}

type NotDone = Exclude<CoreOutcome, typeof CoreOutcome.DONE | typeof CoreOutcome.NEW_RECORD>;

/** The toast of each outcome that needs one; `fallback` is used when the reply gives no text. */
const OUTCOME_TOASTS: Record<NotDone, Omit<CbsNotification, "description"> & { fallback: string }> =
  {
    [CoreOutcome.IN_PROGRESS]: {
      title: "Still Processing",
      type: "warning",
      fallback: "The same request is still being processed. Check the record before retrying.",
    },
    [CoreOutcome.NOT_FOUND]: {
      title: "Record Not Found",
      type: "warning",
      fallback: "Record not found. Please verify the identifier.",
    },
    [CoreOutcome.SESSION_ENDED]: {
      title: "Session Ended",
      type: "error",
      fallback: "Your session has ended. Please sign in again.",
    },
    [CoreOutcome.DENIED]: {
      title: "Access Denied",
      type: "error",
      fallback: "You are not allowed to perform this operation.",
    },
    [CoreOutcome.OUTAGE]: {
      title: "Service Unavailable",
      type: "error",
      fallback: "The core banking service is unavailable. Please try again shortly.",
    },
    [CoreOutcome.REFUSED]: {
      title: "Request Refused",
      type: "error",
      fallback: "The request was refused. Please correct it and try again.",
    },
  };

/**
 * Tells the operator how a request ended, by its outcome (`coreOutcome`): the success message
 * when done and asked for, nothing for a free ID offered as a new record (the screen opens it),
 * else one toast per outcome. `silent` keeps every toast back.
 */
export function announceReply(
  reply: CoreReply,
  options?: ResponseHandlerOptions,
  recordId?: string,
): void {
  if (options?.silent) return;
  const outcome = coreOutcome(reply.statusCode);
  if (outcome === CoreOutcome.NEW_RECORD) return;
  if (outcome === CoreOutcome.DONE) {
    if (options?.successMessage) {
      notifyUser({
        title: options.successTitle || "Success",
        description: options.successMessage,
        type: "success",
      });
    }
    return;
  }

  const { fallback, ...toast } = OUTCOME_TOASTS[outcome];
  const missing =
    outcome === CoreOutcome.NOT_FOUND && recordId ? `Record #${recordId} not found.` : "";
  notifyUser({
    ...toast,
    description: options?.errorMessage || describeReply(reply) || missing || fallback,
  });
}

/**
 * Reads a BFF reply. A body that isn't a reply envelope (a gateway's HTML error page, a crashed
 * server) becomes `FIVEZ3` (service unavailable) naming the HTTP status, never a parse exception.
 */
export async function readReply<T>(res: Response): Promise<CoreReply<T>> {
  const parsed = coreReplySchema.safeParse(await res.json().catch(() => undefined));
  if (parsed.success) return parsed.data as CoreReply<T>;
  return buildCoreReply(CoreStatus.FIVEZ3, { message: `Request failed (HTTP ${res.status})` });
}
