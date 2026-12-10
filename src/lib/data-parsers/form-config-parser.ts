import {
  type FormConfigRecord,
  formConfigRecordSchema,
  type ModelConfigRecord,
  modelConfigRecordSchema,
} from "@/lib/data-schemas";
import { sanitizeFormConfigRecord } from "./form-config-serializer";
import { extractModelConfigRecord, sanitizeModelConfigRecord } from "./model-config-parser";

/* -------------------------------------------------------------------------- */
/* Form Config Parser: a MODEL.CONFIG record and its CONFIG.FORM layout        */
/* -------------------------------------------------------------------------- */

export interface ParsedFormConfig {
  model: ModelConfigRecord;
  form: FormConfigRecord | null;
  isNew: boolean;
  /** Parts of a stored layout dropped because they failed the read schema (empty when clean). */
  repairs: string[];
}

/** Upper bound on repair passes: each pass drops one invalid part. */
const MAX_LAYOUT_REPAIRS = 200;

/**
 * Removes the part at `path` from a JSON tree: an array item is spliced, an object key deleted.
 * A path to a missing value (a required key that isn't there) removes the object that lacks it.
 */
function dropAtPath(root: Record<string, unknown>, path: readonly PropertyKey[]): string | null {
  if (path.length === 0) return null;
  let parent: unknown = root;
  for (const key of path.slice(0, -1)) {
    parent = (parent as Record<PropertyKey, unknown> | undefined)?.[key];
  }
  const last = path[path.length - 1];
  const container = parent as Record<PropertyKey, unknown> | unknown[] | undefined;
  if (!container || typeof container !== "object" || container[last as never] === undefined) {
    return dropAtPath(root, path.slice(0, -1));
  }
  if (Array.isArray(container) && typeof last === "number") container.splice(last, 1);
  else delete (container as Record<PropertyKey, unknown>)[last];
  return path.map(String).join(".");
}

/**
 * Reads a stored layout leniently, so a layout that predates a rule (or was damaged) can still be
 * opened and repaired: each part that fails `formConfigRecordSchema` is dropped (the leaf when it
 * holds a bad value, its owner when a required key is missing) and named in `repairs`. The save
 * rules stay strict, so what is saved again is clean.
 */
function readStoredLayout(
  layout: Record<string, unknown>,
): { form: FormConfigRecord; repairs: string[] } | null {
  const working = structuredClone(layout);
  const repairs: string[] = [];
  for (let pass = 0; pass <= MAX_LAYOUT_REPAIRS; pass++) {
    const parsed = formConfigRecordSchema.safeParse(working);
    if (parsed.success) return { form: sanitizeFormConfigRecord(parsed.data), repairs };
    const issue = parsed.error.issues[0];
    const dropped = dropAtPath(working, issue.path);
    if (!dropped) return null;
    const at = issue.path.map(String).join(".");
    repairs.push(`${dropped}: ${issue.message}${at === dropped ? "" : ` (at ${at})`}`);
  }
  return null;
}

/**
 * Reads a form from its two records, each validated with its own schema: the model
 * (`MODEL.CONFIG`, read leniently so a model missing a header still feeds the palette) and its
 * layout (`CONFIG.FORM`, `null` when the core has none, which makes the form new). A stored
 * layout that fails the read schema is repaired part by part and the repairs are named.
 */
export function parseFormConfig(
  modelRecord: unknown,
  formRecord: unknown,
): { success: true; data: ParsedFormConfig } | { success: false; error: string } {
  const target = extractModelConfigRecord(modelRecord);
  if (!target) {
    return { success: false, error: "MODEL.CONFIG record is empty or invalid" };
  }

  // A model missing a required header (DESCRIPTION, SERVICEPATH...) must still feed the
  // palette: the partial schema validates what is present and the sanitizer fills the rest.
  const modelParsed = modelConfigRecordSchema.safeParse(target);
  const modelResult = modelParsed.success
    ? modelParsed
    : modelConfigRecordSchema.partial().safeParse(target);
  if (!modelResult.success) {
    return { success: false, error: "MODEL.CONFIG record is invalid" };
  }

  // Any stored layout counts, even one holding only a description or routines: treating it as new
  // would let a blank draft overwrite it
  const layout =
    formRecord && typeof formRecord === "object" && !Array.isArray(formRecord)
      ? (formRecord as Record<string, unknown>)
      : undefined;
  const stored = layout ? readStoredLayout(layout) : null;

  return {
    success: true,
    data: {
      model: sanitizeModelConfigRecord(modelResult.data),
      form: stored?.form ?? null,
      isNew: !layout,
      repairs: stored?.repairs ?? [],
    },
  };
}
