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

const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "");
const asRecord = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

/** Reads a `/transaction` body: names upper-cased, a missing value empty, never a throw. */
export function readTransaction(body: unknown): MockTransaction {
  const { context, data } = asRecord(body);
  const ctx = asRecord(context);
  const key = text(ctx.idempotencyKey);
  return {
    context: {
      controlName: text(ctx.controlName).toUpperCase(),
      requestType: text(ctx.requestType).toUpperCase(),
      recordFunction: text(ctx.recordFunction).toUpperCase(),
      userId: text(ctx.userId),
      branchCode: text(ctx.branchCode),
      authLevel: typeof ctx.authLevel === "number" ? ctx.authLevel : 1,
      ...(key ? { idempotencyKey: key } : {}),
    },
    data: asRecord(data),
  };
}

/** The `recordId` of the request's `data`, upper-cased (`""` when absent). */
export const recordIdOf = ({ data }: MockTransaction): string => text(data.recordId).toUpperCase();
