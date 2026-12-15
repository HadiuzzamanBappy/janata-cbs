import type { z } from "zod";

/** Parses JSON text and validates it: null when the text isn't JSON or doesn't match the schema. */
export function parseJsonWith<T>(raw: string, schema: z.ZodType<T>): T | null {
  try {
    const parsed = schema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** Puts a value on a native drag as JSON, under the app's own MIME type. */
export function writeJsonDrag(dataTransfer: DataTransfer, mime: string, value: unknown): void {
  dataTransfer.setData(mime, JSON.stringify(value));
}

/**
 * The drag's value under `mime`, validated: null when absent, not JSON or not matching. Any window
 * can fill a drag, so a drop is never trusted before it passes the schema.
 */
export function readJsonDrag<T>(
  dataTransfer: DataTransfer,
  mime: string,
  schema: z.ZodType<T>,
): T | null {
  const raw = dataTransfer.getData(mime);
  return raw ? parseJsonWith(raw, schema) : null;
}
