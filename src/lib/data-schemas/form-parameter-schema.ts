import { z } from "zod";

/* ========================================================================== */
/* 1. PARAMETER / LOOKUP CONTRACT (Presentation Layer Input Selectors)        */
/* ========================================================================== */

const parameterOptionItemSchema = z.object({
  code: z.union([z.string(), z.number()]),
  label: z.string(),
});

/** Where a choice field's options come from: fixed list, model lookup, or an array inside a record. */
export const CBS_PARAMETER_TYPE = {
  OPTIONS: "O",
  MODEL: "M",
  ARRAY: "A",
} as const;

/** The model an array lookup (`type: "A"`) reads when it names none. */
export const DEFAULT_ARRAY_LOOKUP_MODEL = "LOOKUP";

export const formFieldParameterSchema = z.object({
  type: z.enum(CBS_PARAMETER_TYPE).default(CBS_PARAMETER_TYPE.OPTIONS),
  data: z.array(parameterOptionItemSchema).default([]),
  modelName: z.string().optional(),
  recordId: z.string().optional(),
  arrayField: z.string().optional(),
  codeField: z.string().optional(),
  displayField: z.string().optional(),
  condition: z.string().optional(),
});

export type FormFieldParameter = z.infer<typeof formFieldParameterSchema>;

/** The field's own `PARAMETER`, or the model lookup a `MODELNAME` column implies. */
export function resolveFieldParameter(
  param: FormFieldParameter | undefined,
  modelName: string | undefined,
): FormFieldParameter | undefined {
  const model = modelName?.trim();
  return (
    param ?? (model ? { type: CBS_PARAMETER_TYPE.MODEL, modelName: model, data: [] } : undefined)
  );
}

/** A lookup reads its options from a model (`M`) or from an array inside one record (`A`). */
export const isLookupParameter = (
  param: FormFieldParameter | undefined,
): param is FormFieldParameter =>
  param?.type === CBS_PARAMETER_TYPE.MODEL || param?.type === CBS_PARAMETER_TYPE.ARRAY;

/** Array lookup: the options are the `arrayField` items of record `recordId`. */
export const isArrayLookup = (param: FormFieldParameter | undefined): param is FormFieldParameter =>
  param?.type === CBS_PARAMETER_TYPE.ARRAY;

/** The model a lookup reads, as configured; an array lookup naming none reads the default model. */
export const lookupModelOf = (param: FormFieldParameter | undefined): string =>
  param?.modelName?.trim() || (isArrayLookup(param) ? DEFAULT_ARRAY_LOOKUP_MODEL : "");

/** The fixed options of a field (`O`, or no parameter); none for a lookup. */
export const staticOptionsOf = (
  param: FormFieldParameter | undefined,
): FormFieldParameter["data"] =>
  !param || param.type === CBS_PARAMETER_TYPE.OPTIONS ? (param?.data ?? []) : [];

/** Whether a choice field has something to pick from: a lookup, fixed options, or a `MODELNAME`. */
export const hasFieldOptions = (
  param: FormFieldParameter | undefined,
  modelName: string | undefined,
): boolean =>
  isLookupParameter(param) || staticOptionsOf(param).length > 0 || Boolean(modelName?.trim());

/** A lookup's `condition`: one `field == 'value'` (or `===`) test on each option row. */
const LOOKUP_CONDITION_PATTERN = /^(\w+)\s*(?:===|==)\s*['"]([^'"]+)['"]$/;

export interface LookupCondition {
  readonly field: string;
  readonly value: string;
}

/**
 * Reads a lookup's `condition`. Undefined when it is blank (no filter); null when the text is not
 * a supported condition. The save rules refuse null, and the engine shows no options for it rather
 * than every option.
 */
export function parseLookupCondition(
  condition: string | undefined | null,
): LookupCondition | null | undefined {
  const text = condition?.trim();
  if (!text) return undefined;
  const match = text.match(LOOKUP_CONDITION_PATTERN);
  return match ? { field: match[1], value: match[2] } : null;
}
