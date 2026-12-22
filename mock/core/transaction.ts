import type { CoreWireReply } from "@/lib/data-schemas";
import { CoreStatus } from "@/types";
import { coreFail } from "./response-factory";

/** The `context` of a REST `/transaction` request, as `toCoreRequest` sends it. */
export interface MockContext {
  readonly controlName: string;
  readonly requestType: string;
  readonly recordFunction: string;
  readonly userId: string;
  readonly branchCode: string;
  readonly authLevel: number;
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
const isObject = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);

/**
 * Reads a `/transaction` body as the core does: no `context` or `data` object is `FOURZ16` (body
 * missing), an empty mandatory field or no numeric `authLevel` is `FOURZ18` (mandatory field empty).
 */
export function readTransaction(body: unknown): ReadTransaction {
  const context = isObject(body) ? body.context : undefined;
  const data = isObject(body) ? body.data : undefined;
  if (!isObject(context) || !isObject(data)) {
    return { ok: false, reply: coreFail(CoreStatus.FOURZ16, "Request body is missing") };
  }
  const empty: string[] = MANDATORY_CONTEXT.filter((field) => !text(context[field]));
  if (typeof context.authLevel !== "number") empty.push("authLevel");
  if (empty.length > 0) {
    return {
      ok: false,
      reply: coreFail(CoreStatus.FOURZ18, `Mandatory field empty: ${empty.join(", ")}`),
    };
  }
  const key = text(context.idempotencyKey);
  return {
    ok: true,
    request: {
      context: {
        controlName: text(context.controlName).toUpperCase(),
        requestType: text(context.requestType).toUpperCase(),
        recordFunction: text(context.recordFunction).toUpperCase(),
        userId: text(context.userId),
        branchCode: text(context.branchCode),
        authLevel: context.authLevel as number,
        ...(key ? { idempotencyKey: key } : {}),
      },
      data,
    },
  };
}

/** The `recordId` of the request's `data`, upper-cased (`""` when absent). */
export const recordIdOf = ({ data }: MockTransaction): string => text(data.recordId).toUpperCase();
