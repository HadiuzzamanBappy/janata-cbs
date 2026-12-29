/**
 * @fileoverview Pure Immutable Path Accessors (getFieldValue, setFieldValue, deleteFieldValue)
 * and the field spec behind a value key (findFieldSpecByKey)
 * @module cbs-form-spec/path-utils
 *
 * Core Invariants:
 * - Pure, non-mutating record accessors for flat keys ("AC_NO") and nested dot-paths ("CUSTOMER.profile.name").
 * - Returns a new object reference on writes/deletions without mutating source records.
 * - A list met with a name instead of a row number is read at its first item, on reads and writes:
 *   the core keeps every `Array` column as a list, a single (`S`) one as a list of one, so
 *   `IDDEF.IDPREFIX` is `IDDEF[0].IDPREFIX` and `auditData.inputter` the stamp's maker.
 */

import type { FormElement, FormSection } from "@/lib/data-schemas";

const ROW_INDEX = /^\d+$/;

/** The steps of a path through `values`, with the `0` of the first item where it names none. */
function pathSegments(values: unknown, path: string): string[] {
  const segments: string[] = [];
  let current = values;
  for (const segment of path.split(".")) {
    if (Array.isArray(current) && !ROW_INDEX.test(segment)) {
      segments.push("0");
      current = current[0];
    }
    segments.push(segment);
    current =
      current && typeof current === "object"
        ? (current as Record<string, unknown>)[segment]
        : undefined;
  }
  return segments;
}

// ─────────────────────────────────────────────────────────────────────────────
// Value Readers
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Safely reads values from flat or nested dot-path object dictionaries.
 * Checks for direct flat hit first, then performs dotted path traversal.
 *
 * @example
 * getFieldValue(values, "IDDEF.IDPREFIX") // values["IDDEF.IDPREFIX"] ?? values.IDDEF?.[0]?.IDPREFIX
 *
 * @param values Source dictionary or record state.
 * @param path Direct key or dot-notated nested path.
 * @returns Resolved value, or undefined if not found.
 */
export function getFieldValue(
  values: Record<string, unknown> | undefined | null,
  path: string,
): unknown {
  if (!values || !path) return undefined;

  // 1. Direct hit (e.g. flat key or already flattened dictionary)
  if (path in values && values[path] !== undefined) {
    return values[path];
  }

  // 2. Nested path resolution (e.g. "CUSTOMER.name" -> values?.CUSTOMER?.name)
  if (path.includes(".")) {
    const segments = pathSegments(values, path);
    let current: unknown = values;
    for (const seg of segments) {
      if (current === null || current === undefined || typeof current !== "object") {
        return undefined;
      }
      current = (current as Record<string, unknown>)[seg];
    }
    return current;
  }

  return undefined;
}

// ─────────────────────────────────────────────────────────────────────────────
// Value Writers & Mutators (Immutable)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Immutably sets a value at a flat or dot-notated path.
 * Creates intermediate objects or arrays as needed and returns a new cloned record.
 * `undefined` removes a nested key, so an inner field left out of its group isn't stored at all.
 *
 * @example
 * setFieldValue(record, "CUSTOMER.name", "Jane")
 *
 * @param record Source record state.
 * @param path Target property path.
 * @param value New value to assign.
 * @returns Cloned record with updated path value.
 */
export function setFieldValue<T extends Record<string, unknown>>(
  record: T,
  path: string,
  value: unknown,
): T {
  if (!record || !path) return record;

  if (!path.includes(".")) {
    return { ...record, [path]: value };
  }

  const segments = pathSegments(record, path);
  const root = { ...record };
  let current: Record<string, unknown> = root;

  for (let i = 0; i < segments.length - 1; i++) {
    const seg = segments[i];
    const nextSeg = segments[i + 1];
    const isNextNumeric = ROW_INDEX.test(nextSeg);

    const nextVal = current[seg];
    if (Array.isArray(nextVal)) {
      current[seg] = [...nextVal];
    } else if (nextVal && typeof nextVal === "object") {
      current[seg] = { ...(nextVal as Record<string, unknown>) };
    } else {
      current[seg] = isNextNumeric ? [] : {};
    }
    current = current[seg] as Record<string, unknown>;
  }

  const lastSeg = segments[segments.length - 1];
  if (value === undefined && !Array.isArray(current)) {
    delete current[lastSeg];
  } else {
    current[lastSeg] = value;
  }
  return root;
}

/**
 * Immutably removes a key or array element at a flat or dot-notated path.
 *
 * @param record Source record state.
 * @param path Target property path to remove.
 * @returns Cloned record with target path removed.
 * @internal Exported only for scripts/verify.
 */
export function deleteFieldValue<T extends Record<string, unknown>>(record: T, path: string): T {
  if (!record || !path) return record;

  if (!path.includes(".")) {
    const next = { ...record };
    delete next[path];
    return next;
  }

  const segments = pathSegments(record, path);
  const root = { ...record };
  let current: Record<string, unknown> = root;

  for (let i = 0; i < segments.length - 1; i++) {
    const seg = segments[i];
    if (!current[seg] || typeof current[seg] !== "object") {
      return root;
    }
    current[seg] = Array.isArray(current[seg])
      ? [...(current[seg] as unknown[])]
      : { ...(current[seg] as Record<string, unknown>) };
    current = current[seg] as Record<string, unknown>;
  }

  const lastSeg = segments[segments.length - 1];
  if (Array.isArray(current)) {
    const idx = Number(lastSeg);
    if (!Number.isNaN(idx)) {
      current.splice(idx, 1);
    }
  } else {
    delete current[lastSeg];
  }

  return root;
}

// ─────────────────────────────────────────────────────────────────────────────
// Value Key → Field Spec
// ─────────────────────────────────────────────────────────────────────────────

/**
 * The field spec behind a value key: a top-level `NAME`, or an inner field of an object group
 * (`ADDRESS.0.city`; numeric segments are row indexes).
 */
export function findFieldSpecByKey(sections: FormSection[], key: string): FormElement | undefined {
  const fields = sections.flatMap((s) => s.fields ?? []);
  const direct = fields.find((f) => f.NAME === key);
  if (direct) return direct;

  const [head, ...rest] = key.split(".");
  let current = fields.find((f) => f.NAME === head);
  for (const segment of rest) {
    if (!current) return undefined;
    if (/^\d+$/.test(segment)) continue;
    current = (current.PROP ?? []).find((f) => f.NAME === segment);
  }
  return current;
}
