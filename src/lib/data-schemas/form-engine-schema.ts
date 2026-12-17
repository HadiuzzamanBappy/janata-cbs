/**
 * The form layout (`frmElements` of a CONFIG.FORM record): its fields, the cards and tabs that
 * group them, and the rules that make a field react to the others.
 */
import { z } from "zod";
import { formFieldParameterSchema } from "./form-parameter-schema";
import { formWidgetShape } from "./form-widget-schema";
import { baseFieldSchema } from "./model-config-schema";

/** `ON_CHANGE`: when this field changes, write into the `target` field. */
const formOnChangeRuleSchema = z.object({
  target: z.string().min(1, "Target field key is required"),
  action: z.enum(["join", "copy", "clear", "uppercase", "lowercase"]).default("copy"),
  delimiter: z.string().optional(),
});

/** `TRANSFORM`: how the typed value is reshaped. */
const fieldTransformSchema = z.enum(["uppercase", "lowercase", "trim", "stripWhitespace", "none"]);
export type FieldTransform = z.infer<typeof fieldTransformSchema>;

/** `CASCADE`: when this field equals `when`, set the fields in `set`. */
const fieldCascadeRuleSchema = z.object({
  when: z.unknown().refine((v) => v !== undefined, "Cascade 'when' condition is required"),
  set: z.record(z.string(), z.unknown()),
});
export type FieldCascadeRule = z.infer<typeof fieldCascadeRuleSchema>;

/** `VALIDATION`: `min` / `max` is the value range for numbers, the length range for text. */
const fieldValidationRuleSchema = z.object({
  matches: z.string().optional(),
  message: z.string().optional(),
  min: z.number().optional(),
  max: z.number().optional(),
});
export type FieldValidationRule = z.infer<typeof fieldValidationRuleSchema>;

const fieldConditionOperatorSchema = z.enum([
  "eq",
  "neq",
  "in",
  "notIn",
  "gt",
  "lt",
  "gte",
  "lte",
  "truthy",
  "falsy",
]);

/** One test on another field; `truthy` / `falsy` need no `value`. */
const singleFieldConditionSchema = z
  .object({
    field: z.string().min(1, "Target dependency field is required"),
    operator: fieldConditionOperatorSchema.default("eq"),
    value: z.unknown().optional(),
  })
  .refine((c) => c.operator === "truthy" || c.operator === "falsy" || c.value !== undefined, {
    message: "Condition 'value' is required for this operator",
    path: ["value"],
  });
type SingleFieldCondition = z.infer<typeof singleFieldConditionSchema>;

/** `VISIBLE_WHEN` / `DISABLED_WHEN`: one test, or tests nested with `and` / `or`. */
export type FieldVisibilityCondition =
  SingleFieldCondition | { and: FieldVisibilityCondition[] } | { or: FieldVisibilityCondition[] };

const fieldVisibilityConditionSchema: z.ZodType<FieldVisibilityCondition> = z.lazy(() =>
  z.union([
    singleFieldConditionSchema,
    z.object({ and: z.array(fieldVisibilityConditionSchema).min(1) }),
    z.object({ or: z.array(fieldVisibilityConditionSchema).min(1) }),
  ]),
);

/** Field widths; an unset `WIDTH` is worked out from the column's `LENGTH`. */
export const SEMANTIC_WIDTH_TOKENS = ["xs", "sm", "md", "lg", "xl", "xxl", "full"] as const;
export type SemanticWidthToken = (typeof SEMANTIC_WIDTH_TOKENS)[number];

/** A form setting the core may send as `null`: read as unset. */
const unsetWhenNull = <T extends z.ZodType>(schema: T) =>
  schema
    .nullish()
    .transform((v) => v ?? undefined)
    .optional();

// Built from the column shape, not `baseFieldSchema` itself: a model column keeps the core's keys,
// but a form field keeps only the keys the designer authors, so unknown keys never reach
// CONFIG.FORM. `REQUIRED` and `MODELNAME` have no default here: unset means "use the model's value".
const baseFormElementSchema = z.object({
  ...baseFieldSchema.shape,
  REQUIRED: unsetWhenNull(z.boolean()),
  MODELNAME: z.string().trim().toUpperCase().optional(),
  LABEL: z.string().optional(),
  WIDTH: unsetWhenNull(z.enum(SEMANTIC_WIDTH_TOKENS)),
  DISABLED: z.boolean().optional(),
  ENRICHTEXT: z.string().optional(),
  DEFAULTVALUE: z.string().optional(),
  FIXEDVALUE: z.string().optional(),
  PARAMETER: formFieldParameterSchema.optional(),
  VISIBLE_WHEN: fieldVisibilityConditionSchema.optional(),
  DISABLED_WHEN: fieldVisibilityConditionSchema.optional(),
  ON_CHANGE: formOnChangeRuleSchema.optional(),
  TRANSFORM: fieldTransformSchema.optional(),
  CASCADE: z.array(fieldCascadeRuleSchema).optional(),
  VALIDATION: fieldValidationRuleSchema.optional(),
  ...formWidgetShape,
});

/** One form field; an `Array` field has its child fields in `PROP`. */
export type FormElement = z.infer<typeof baseFormElementSchema> & {
  PROP?: FormElement[];
};

export const formElementSchema: z.ZodType<FormElement> = baseFormElementSchema.extend({
  PROP: z.lazy(() => z.array(formElementSchema)).optional(),
});

/**
 * `card` (a titled box) or `tab` (a pane in a tab group). `field` is a loose field with no
 * container: in memory only, it is stored as the bare field and takes a full row on screen.
 */
export const formContainerTypeSchema = z.enum(["card", "tab", "field"]);
export type FormContainerType = z.infer<typeof formContainerTypeSchema>;

/** Spacing presets for a form or one container. */
const FORM_DENSITIES = ["compact", "normal", "spacious"] as const;
export type FormDensity = (typeof FORM_DENSITIES)[number];
export const DEFAULT_FORM_DENSITY: FormDensity = "compact";

/** Label beside the input (`horizontal`) or above it (`stacked`). */
const FORM_LAYOUTS = ["horizontal", "stacked"] as const;
export type FormLayout = (typeof FORM_LAYOUTS)[number];
export const DEFAULT_FORM_LAYOUT: FormLayout = "horizontal";

/** A container's look: card style, spacing, tab style and height, badge. Unset means default. */
export const containerConfigSchema = z.object({
  /** Card style; `ghost` is frameless. */
  variant: z.enum(["default", "subtle", "bordered", "elevated", "ghost"]).optional(),
  density: z.enum(FORM_DENSITIES).optional(),
  /** Tab group style and height (renderers fall back to `card` / `auto`). */
  tabVariant: z.enum(["card", "workbench", "pills"]).optional(),
  heightMode: z.enum(["auto", "fill", "fixed"]).optional(),
  minHeight: z
    .union([
      z.number().nonnegative(),
      z
        .string()
        .trim()
        .regex(/^\d+(\.\d+)?(px|rem|em|%|vh|vw)?$/, "Invalid CSS length"),
    ])
    .optional(),
  badge: z.string().optional(),
  badgeVariant: z.enum(["default", "secondary", "outline", "destructive"]).optional(),
});
export type ContainerConfig = z.infer<typeof containerConfigSchema>;

/** A card or tab and its fields. Tabs sharing a `groupId` form one tab group. */
const formSectionSchema = z.object({
  id: z.string().min(1, "Section ID is required"),
  title: z.string().optional(),
  description: z.string().optional(),
  containerType: formContainerTypeSchema.default("card"),
  groupId: z.string().optional(),
  groupTitle: z.string().optional(),
  /** Grid columns inside the section. */
  columns: z.number().int().min(1).max(4).optional(),
  collapsible: z.boolean().optional(),
  isCollapsed: z.boolean().optional(),
  containerConfig: containerConfigSchema.optional(),
  fields: z.array(formElementSchema).default([]),
});
export type FormSection = z.infer<typeof formSectionSchema>;

/** A card or tab in `frmElements.elements`; its fields live inside it. */
const storedContainerSchema = formSectionSchema.extend({
  containerType: formContainerTypeSchema.exclude(["field"]),
});

/** One entry of `frmElements.elements`: a container (it has `containerType`) or a bare field. */
const storedFormElementSchema = z.union([storedContainerSchema, formElementSchema]);

/** The in-memory section of a loose field read from `elements[index]`. */
const looseFieldSection = (field: FormElement, index: number): FormSection => ({
  id: `fld_${index}`,
  containerType: "field",
  fields: [field],
});

/**
 * The stored layout: one ordered `elements` list of bare fields and containers, so a loose field
 * costs only its own JSON. Read into `sections` (a loose field becomes a one-field `"field"`
 * section) for the compiler, renderer and designer; `serializeFormConfigRecord` writes it back.
 */
export const formElementsContainerSchema = z
  .object({
    layout: z.enum(FORM_LAYOUTS).optional(),
    density: z.enum(FORM_DENSITIES).optional(),
    elements: z.array(storedFormElementSchema).default([]),
  })
  .transform(({ elements, ...rest }) => ({
    ...rest,
    sections: elements.map(
      (el, idx): FormSection => ("containerType" in el ? el : looseFieldSection(el, idx)),
    ),
  }));

/** The in-memory layout (`sections`) every screen renders and the designer edits. */
export type FormElementsContainer = z.output<typeof formElementsContainerSchema>;
