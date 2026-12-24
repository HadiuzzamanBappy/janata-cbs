/**
 * @fileoverview Reactive Field Behaviors (Transforms, Cascades, Conditions, OnChange)
 * @module cbs-form-spec/field-rules
 *
 * Core Invariants:
 * - Pure, stateless evaluation of reactive form behavior rules without component state side-effects.
 * - Supports compound boolean logic ("and", "or") and granular relational operators for visibility.
 * - Evaluates declarative value transforms and cascading default updates upon field modification.
 */

import {
  AUDIT_COLUMN,
  type BooleanWidgetConfig,
  type FieldCascadeRule,
  type FieldTransform,
  type FieldVisibilityCondition,
  type FormElement,
} from "@/lib/data-schemas";
import { getFieldValue } from "./path-utils";

type OnChangeAction = NonNullable<FormElement["ON_CHANGE"]>["action"];

/** Rule equality: the same value, or the same text (a stored "1" matches the number 1). */
const looseEquals = (a: unknown, b: unknown): boolean =>
  a === b || String(a ?? "") === String(b ?? "");

// ─────────────────────────────────────────────────────────────────────────────
// Declarative Value Transforms
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Applies declarative string formatting transforms to user input values.
 *
 * Supported transforms:
 * - "stripWhitespace": Removes all spaces and linebreaks.
 * - "uppercase": Converts alphabetic characters to uppercase.
 * - "lowercase": Converts alphabetic characters to lowercase.
 * - "trim": Trims leading and trailing whitespace. Text widgets apply it on blur, not per
 *   keystroke (see `isLiveTransform`), so the operator can type a space between words.
 *
 * @param transform Transform identifier configured on the field.
 * @param val Raw user input value.
 * @returns Transformed value, or unchanged original value if not applicable.
 */
export function applyFieldTransform(
  transform: FieldTransform | undefined | null,
  val: unknown,
): unknown {
  if (!transform || transform === "none" || typeof val !== "string") {
    return val;
  }
  switch (transform) {
    case "stripWhitespace":
      return val.replace(/\s+/g, "");
    case "uppercase":
      return val.toUpperCase();
    case "lowercase":
      return val.toLowerCase();
    case "trim":
      return val.trim();
    default:
      return val;
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Boolean Wire Values (BOOLEAN_CONFIG.trueValue / falseValue)
// ─────────────────────────────────────────────────────────────────────────────

const TRUTHY_TOKENS = new Set(["true", "1", "y", "yes"]);

/** Whether a stored value means "on": the configured true value, else true / 1 / Y / yes. */
export function isBooleanOn(value: unknown, config?: BooleanWidgetConfig | null): boolean {
  if (config?.trueValue) return String(value ?? "") === config.trueValue;
  if (typeof value === "boolean") return value;
  return TRUTHY_TOKENS.has(
    String(value ?? "")
      .trim()
      .toLowerCase(),
  );
}

/**
 * The value stored for on / off: the configured wire values, else `true` / `false`. With only an on
 * value configured, off is `undefined`: the record leaves the field out.
 */
export function toBooleanValue(on: boolean, config?: BooleanWidgetConfig | null): unknown {
  if (on) return config?.trueValue || true;
  return config?.falseValue || (config?.trueValue ? undefined : false);
}

/** True when the transform runs on every change; `trim` waits for blur. */
export function isLiveTransform(transform: FieldTransform | undefined | null): boolean {
  return Boolean(transform) && transform !== "none" && transform !== "trim";
}

/** `in` / `notIn` list: an array, or a comma-separated string as the designer stores it. */
function toConditionList(expected: unknown): unknown[] {
  if (Array.isArray(expected)) return expected;
  if (expected === undefined || expected === null || expected === "") return [];
  return String(expected)
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

// ─────────────────────────────────────────────────────────────────────────────
// Reactive Cascading Defaults
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Evaluates cascading field mutations triggered when a source field value changes.
 * Every rule whose `when` matches `val` (exact scalar, or one of an array) contributes its `set`;
 * a later rule wins on the same target.
 *
 * @param cascadeRules List of cascade definitions configured on the field.
 * @param val Current value of the source field.
 * @returns Key-value map of dependent field updates, or null if no rules match.
 */
export function evaluateFieldCascade(
  cascadeRules: FieldCascadeRule[] | undefined | null,
  val: unknown,
): Record<string, unknown> | null {
  if (!Array.isArray(cascadeRules) || cascadeRules.length === 0) return null;

  const matches = (item: unknown) => looseEquals(item, val);
  const patch: Record<string, unknown> = {};
  for (const rule of cascadeRules) {
    if (!rule?.set) continue;
    const hit = Array.isArray(rule.when) ? rule.when.some(matches) : matches(rule.when);
    if (hit) Object.assign(patch, rule.set);
  }
  return Object.keys(patch).length > 0 ? patch : null;
}

// ─────────────────────────────────────────────────────────────────────────────
// Visibility & Interactive Conditions
// ─────────────────────────────────────────────────────────────────────────────

/**
 * The value a condition tests. `auditData.*` names a field of the record's audit stamp, which the
 * core keeps as the one item of the `auditData` list; any other path is read as it is.
 */
function conditionTarget(values: Record<string, unknown>, path: string): unknown {
  const audit = values[AUDIT_COLUMN];
  const inStamp = path.startsWith(`${AUDIT_COLUMN}.`) && Array.isArray(audit);
  return getFieldValue(inStamp ? { [AUDIT_COLUMN]: audit[0] } : values, path);
}

/**
 * Evaluates dynamic conditions (VISIBLE_WHEN, DISABLED_WHEN)
 * against the current form values state.
 *
 * Supported operators:
 * - "eq" / "neq": Exact value equality / inequality.
 * - "in" / "notIn": Array inclusion / exclusion.
 * - "gt" / "lt" / "gte" / "lte": Numerical comparison.
 * - "truthy" / "falsy": Existence / non-existence check.
 * - Compound "and" / "or": Recursive nested group evaluation.
 *
 * @param condition Condition specification attached to the form element.
 * @param values Current form state values dictionary.
 * @returns Boolean indicating whether the condition evaluates to true.
 */
export function evaluateFieldCondition(
  condition: FieldVisibilityCondition | undefined | null,
  values: Record<string, unknown> | null | undefined,
): boolean {
  if (!condition) return true;
  const currentValues = values || {};

  // 1. Compound 'and'
  if ("and" in condition && Array.isArray(condition.and)) {
    return condition.and.every((cond) => evaluateFieldCondition(cond, currentValues));
  }

  // 2. Compound 'or'
  if ("or" in condition && Array.isArray(condition.or)) {
    return condition.or.some((cond) => evaluateFieldCondition(cond, currentValues));
  }

  // 3. Single field condition
  if ("field" in condition && typeof condition.field === "string") {
    const targetVal = conditionTarget(currentValues, condition.field);
    const op = condition.operator || "eq";
    const expected = condition.value;

    switch (op) {
      case "eq":
        return looseEquals(targetVal, expected);
      case "neq":
        return !looseEquals(targetVal, expected);
      case "in":
        return toConditionList(expected).some((item) => looseEquals(item, targetVal));
      case "notIn":
        return !toConditionList(expected).some((item) => looseEquals(item, targetVal));
      case "gt":
        return Number(targetVal) > Number(expected);
      case "lt":
        return Number(targetVal) < Number(expected);
      case "gte":
        return Number(targetVal) >= Number(expected);
      case "lte":
        return Number(targetVal) <= Number(expected);
      case "truthy":
        return Boolean(targetVal);
      case "falsy":
        return !targetVal;
      default:
        return true;
    }
  }

  return true;
}

// ─────────────────────────────────────────────────────────────────────────────
// Reactive OnChange Actions
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Evaluates the ON_CHANGE action: the value written to the target field.
 * "copy" copies, "clear" empties the target, "join" joins array items, and the case actions
 * copy in upper or lower case.
 *
 * @param action The ON_CHANGE action.
 * @param val Current field value.
 * @param delimiter Delimiter string used when joining array elements (default: "#").
 * @returns Resulting transformed value.
 */
export function evaluateOnChangeRule(
  action: OnChangeAction,
  val: unknown,
  delimiter: string = "#",
): unknown {
  if (action === "clear") {
    return "";
  }
  if (action === "join") {
    return Array.isArray(val) ? val.filter(Boolean).join(delimiter) : String(val ?? "");
  }
  if (action === "uppercase") {
    return typeof val === "string" ? val.toUpperCase() : val;
  }
  if (action === "lowercase") {
    return typeof val === "string" ? val.toLowerCase() : val;
  }
  return val;
}
