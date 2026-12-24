import type { CoreWireReply } from "@/lib/data-schemas";
import { CoreStatus } from "@/types";
import { coreFail } from "./response-factory";

/** The `context` of a REST `/transaction` request, as `/api/proxy` sends it (`buildCoreRequest`). */
export interface MockContext {
  readonly controlName: string;
  readonly requestType: string;
  readonly recordFunction: string;
  readonly userId: string;
  readonly branchCode: string;
  /** Missing = the model's own level */
  readonly authLevel?: number;
  /** Which copy a read or a list wants: `LIVE` or `UNA` */
  readonly association?: string;
  readonly channel?: string;
  readonly idempotencyKey?: string;
}

/** One REST `/transaction` request: `{ context, data }`. */
export interface MockTransaction {
  readonly context: MockContext;
  readonly data: Record<string, unknown>;
}

/** A `/transaction` body read: the request, or the core's refusal of it. */
export type ReadTransaction =
  | { readonly ok: true; readonly request: MockTransaction }
  | { readonly ok: false; readonly reply: CoreWireReply };

/** The `context` fields every request carries (`rest/*.json`); an empty one is refused. */
const MANDATORY_CONTEXT = [
  "controlName",
  "requestType",
  "recordFunction",
  "userId",
  "branchCode",
] as const;

const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "");
export const isObject = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);

/**
 * Reads a `/transaction` body as the core does: no `context` or `data` object is `FOURZ16` (body
 * missing), an empty mandatory field or an `authLevel` that isn't a number is `FOURZ18` (mandatory
 * field empty). No `authLevel` at all is fine: the model's own applies.
 */
export function readTransaction(body: unknown): ReadTransaction {
  const context = isObject(body) ? body.context : undefined;
  const data = isObject(body) ? body.data : undefined;
  if (!isObject(context) || !isObject(data)) {
    return { ok: false, reply: coreFail(CoreStatus.FOURZ16, "Request body is missing") };
  }
  const empty: string[] = MANDATORY_CONTEXT.filter((field) => !text(context[field]));
  const { authLevel } = context;
  const hasLevel = typeof authLevel === "number";
  if (authLevel !== undefined && !hasLevel) empty.push("authLevel");
  if (empty.length > 0) {
    return {
      ok: false,
      reply: coreFail(CoreStatus.FOURZ18, `Mandatory field empty: ${empty.join(", ")}`),
    };
  }
  const key = text(context.idempotencyKey);
  const channel = text(context.channel);
  const association = text(context.association);
  return {
    ok: true,
    request: {
      context: {
        controlName: text(context.controlName),
        requestType: text(context.requestType),
        recordFunction: text(context.recordFunction),
        userId: text(context.userId),
        branchCode: text(context.branchCode),
        ...(hasLevel ? { authLevel } : {}),
        ...(association ? { association } : {}),
        ...(channel ? { channel } : {}),
        ...(key ? { idempotencyKey: key } : {}),
      },
      data,
    },
  };
}

/** The `recordId` of the request's `data`, as sent (`""` when absent). */
export const recordIdOf = ({ data }: MockTransaction): string => text(data.recordId);
