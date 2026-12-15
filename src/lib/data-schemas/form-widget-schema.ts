/**
 * How a form field is shown and edited (its widget), which widgets fit which column, and each
 * widget's own settings. The column's type, structure, length and linked model decide the fit.
 */

import { z } from "zod";
import {
  CBS_PROPERTY_STRUCTURE,
  CBS_PROPERTY_TYPE,
  type PropertyStructure,
  type PropertyType,
} from "./model-config-schema";

const formWidgetTypeSchema = z.enum([
  "text",
  "textarea",
  "number",
  "amount",
  "rate",
  "date",
  "datetime",
  "time",
  "select",
  "radio-group",
  "switch",
  "checkbox",
  "checkbox-group",
  "segmented",
]);
export type FormWidgetType = z.infer<typeof formWidgetTypeSchema>;
export const FORM_WIDGET_TYPES = formWidgetTypeSchema.options;

/** Widgets that pick from a list, so they need options unless a model lookup feeds them. */
export const CHOICE_WIDGETS: ReadonlySet<string> = new Set<FormWidgetType>([
  "select",
  "radio-group",
  "segmented",
  "checkbox-group",
]);

/** Widgets holding one value, so they need a single (`S`) column. */
const SINGLE_VALUE_WIDGETS: ReadonlySet<string> = new Set<FormWidgetType>([
  "checkbox",
  "switch",
  "radio-group",
  "segmented",
]);

/** Widgets sized by their content (`w-auto`), never by the field's width. */
export const INLINE_WIDTH_WIDGETS: ReadonlySet<string> = new Set<FormWidgetType>([
  "switch",
  "checkbox",
  "radio-group",
  "checkbox-group",
  "segmented",
]);

/** The widgets each column type can use, before the structure and length rules. */
const COMPATIBLE_WIDGETS_FOR_TYPE: Record<PropertyType, readonly FormWidgetType[]> = {
  String: ["text", "textarea", "select", "radio-group", "segmented", "checkbox", "checkbox-group"],
  Number: ["number", "amount", "rate", "select", "radio-group", "segmented"],
  Boolean: ["switch", "checkbox", "radio-group", "segmented"],
  Date: ["date"],
  DateTime: ["datetime", "date"],
  Time: ["time"],
  Array: [],
};

/** The widget a new field of each column type starts with. */
const DEFAULT_WIDGET_FOR_TYPE: Record<PropertyType, FormWidgetType> = {
  String: "text",
  Number: "number",
  Boolean: "checkbox",
  Date: "date",
  DateTime: "datetime",
  Time: "time",
  Array: "text",
};

/** Shortest column a `textarea` may edit: shorter text belongs in a single-line input. */
const TEXTAREA_MIN_LENGTH = 80;

interface WidgetEligibilityContext {
  type: PropertyType | string;
  structure?: PropertyStructure;
  length?: number;
  modelName?: string;
}

const typeOf = (type: PropertyType | string): PropertyType =>
  (type || CBS_PROPERTY_TYPE.STRING).trim() as PropertyType;

export function getDefaultWidgetForType(type: PropertyType | string): FormWidgetType {
  return DEFAULT_WIDGET_FOR_TYPE[typeOf(type)] ?? "text";
}

/**
 * Why `widget` can't edit this column, or null when it can. The one place the rules live:
 * a column with a linked model takes only `select`; otherwise the widget must suit the column
 * type, `checkbox-group` needs a multi (`M`) column, a single-value widget a single (`S`) one, and
 * `textarea` a column of at least `TEXTAREA_MIN_LENGTH`. `label` names the widget in the message.
 */
export function widgetIneligibleReason(
  context: WidgetEligibilityContext,
  widget: FormWidgetType,
  label: string = widget,
): string | null {
  const model = context.modelName?.trim();
  if (model) return widget === "select" ? null : `Locked to Select (Dropdown) for model ${model}`;
  if (!COMPATIBLE_WIDGETS_FOR_TYPE[typeOf(context.type)]?.includes(widget)) {
    return `Incompatible with ${context.type} data type`;
  }
  const structure = context.structure ?? CBS_PROPERTY_STRUCTURE.SINGLE;
  if (widget === "checkbox-group" && structure !== CBS_PROPERTY_STRUCTURE.MULTI) {
    return `${label} requires Multi-Value (M) structure`;
  }
  if (SINGLE_VALUE_WIDGETS.has(widget) && structure !== CBS_PROPERTY_STRUCTURE.SINGLE) {
    return `${label} requires Single (S) structure`;
  }
  if (
    widget === "textarea" &&
    context.length !== undefined &&
    context.length < TEXTAREA_MIN_LENGTH
  ) {
    return `${label} requires column length >= ${TEXTAREA_MIN_LENGTH} characters`;
  }
  return null;
}

/** The widgets that can edit this column (those with no `widgetIneligibleReason`). */
export function getCompatibleWidgets(context: WidgetEligibilityContext): FormWidgetType[] {
  if (context.modelName?.trim()) return ["select"];
  return (COMPATIBLE_WIDGETS_FOR_TYPE[typeOf(context.type)] ?? []).filter(
    (widget) => widgetIneligibleReason(context, widget) === null,
  );
}

/** Whether `widget` (any case) can edit a column of this type and structure. */
export function isWidgetCompatibleWithType(
  type: PropertyType | string,
  widget: FormWidgetType | string,
  structure: PropertyStructure = CBS_PROPERTY_STRUCTURE.SINGLE,
  options?: { length?: number; modelName?: string },
): boolean {
  const normWidget = (widget || "text").trim().toLowerCase() as FormWidgetType;
  return widgetIneligibleReason({ type, structure, ...options }, normWidget) === null;
}

// Each setting below is honoured by the form engine. Value ranges live in VALIDATION.min / max and
// text shaping in TRANSFORM, so nothing is configured in two places.

/** `number` and `amount`: decimal places allowed (validated) and the amount's currency badge. */
const numberWidgetConfigSchema = z.object({
  currencyCode: z.string().optional(),
  decimals: z.number().int().min(0).max(8).optional(),
});

/** `rate`: decimal places allowed (validated) and the suffix badge (default `%`). */
const rateWidgetConfigSchema = z.object({
  decimals: z.number().int().min(0).max(8).optional(),
  suffix: z.string().optional(),
});

/** Whole days from today (negative = past). A cleared input (`""` or `null`) means no limit. */
const dayOffsetSchema = z.preprocess(
  (v) => (v === "" || v === null ? undefined : v),
  z.number().int().optional(),
);

/** `date` / `datetime`: the allowed range, in days from today. */
const dateWidgetConfigSchema = z.object({
  minDateOffset: dayOffsetSchema,
  maxDateOffset: dayOffsetSchema,
});

/**
 * `switch` / `checkbox`: badge labels, and the values written for on / off. Wire values are for
 * String columns (e.g. `Y` / `N`); unset, the field stores `true` / `false`.
 */
const booleanWidgetConfigSchema = z.object({
  activeLabel: z.string().optional(),
  inactiveLabel: z.string().optional(),
  trueValue: z.string().optional(),
  falseValue: z.string().optional(),
});
export type BooleanWidgetConfig = z.infer<typeof booleanWidgetConfigSchema>;

/** A form field's widget and its settings, spread into the form field schema. */
export const formWidgetShape = {
  WIDGET: formWidgetTypeSchema.optional(),
  NUMBER_CONFIG: numberWidgetConfigSchema.optional(),
  RATE_CONFIG: rateWidgetConfigSchema.optional(),
  DATE_CONFIG: dateWidgetConfigSchema.optional(),
  BOOLEAN_CONFIG: booleanWidgetConfigSchema.optional(),
};
