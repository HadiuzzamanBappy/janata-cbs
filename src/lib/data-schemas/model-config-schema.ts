/**
 * `MODEL.DEFINITION`: the table behind a screen (its name, columns and record IDs), plus the
 * column rules every form inherits. The read schema fills in defaults and still needs a table
 * name, description, table type (G or B), service path and a name on every column. Keys it
 * doesn't know are dropped: the REST core's models hold only these, and a save writes every one
 * of them (`sanitizeModelConfigRecord`). The save rules are in `model-config-save-schema.ts`.
 */

import { z } from "zod";
import { auditDataSchema, storedAuthLevelSchema } from "./common-schema";

/**
 * The 7 column types. Compare with this constant (`=== CBS_PROPERTY_TYPE.ARRAY`); declared values
 * (field-spec JSON, mock rows) use the plain literal (`TYPE: "Array"`), which TypeScript still
 * checks and which stays copy-paste-ready for the database.
 */
export const CBS_PROPERTY_TYPE = {
  STRING: "String",
  NUMBER: "Number",
  BOOLEAN: "Boolean",
  DATE: "Date",
  DATETIME: "DateTime",
  TIME: "Time",
  ARRAY: "Array",
} as const;

const propertyTypeSchema = z.enum(CBS_PROPERTY_TYPE);
export type PropertyType = z.infer<typeof propertyTypeSchema>;

/** The column types in order (the model designer's type list). */
export const PROPERTY_TYPES = propertyTypeSchema.options;

/** The types a nested column may have: all but `Array`. */
export const SUB_PROPERTY_TYPES: readonly PropertyType[] = PROPERTY_TYPES.filter(
  (t) => t !== CBS_PROPERTY_TYPE.ARRAY,
);

/** Whether a column holds one value (`S`) or a list of values (`M`). */
export const CBS_PROPERTY_STRUCTURE = {
  SINGLE: "S",
  MULTI: "M",
} as const;

const propertyStructureSchema = z.enum(CBS_PROPERTY_STRUCTURE);
export type PropertyStructure = z.infer<typeof propertyStructureSchema>;

/** Types whose length is fixed. `String` and `Number` take the length set on the column. */
export const FIXED_PROPERTY_LENGTHS: Readonly<Partial<Record<PropertyType, number>>> = {
  Date: 10,
  DateTime: 20,
  Time: 8,
  Boolean: 1,
  Array: 0,
};

/** The length of a `String` or `Number` column that sets none. */
export const DEFAULT_PROPERTY_LENGTH = 50;

/** A column's length: fixed for its type, else the given length if above 0, else `DEFAULT_PROPERTY_LENGTH`. */
export function resolvePhysicalLength(type: PropertyType, length?: number): number {
  const fixed = FIXED_PROPERTY_LENGTHS[type];
  if (fixed !== undefined) return fixed;

  const whole = Math.floor(length ?? 0);
  return Number.isFinite(whole) && whole > 0 ? whole : DEFAULT_PROPERTY_LENGTH;
}

/**
 * A field's structure on a form. `Boolean` is always single. A single column can never become
 * multi on a form (the table can't store a list); a multi column may be shown as single.
 */
export function resolvePhysicalStructure(
  type: PropertyType,
  modelStructure?: PropertyStructure,
  formStructure?: PropertyStructure,
): PropertyStructure {
  const { SINGLE, MULTI } = CBS_PROPERTY_STRUCTURE;
  if (type === CBS_PROPERTY_TYPE.BOOLEAN || modelStructure === SINGLE) return SINGLE;
  if (modelStructure === MULTI) return formStructure === SINGLE ? SINGLE : MULTI;
  return formStructure === MULTI ? MULTI : SINGLE;
}

/** One column, without nested columns. The form field schema builds on it. */
export const baseFieldSchema = z.object({
  SN: z.coerce.string().default(""),
  NAME: z
    .string()
    .trim()
    .min(1, "Property name is required")
    .regex(
      /^_?[a-zA-Z][a-zA-Z0-9_]*$/,
      "Property name must start with a letter, or _ and a letter, and contain only letters, numbers and _",
    ),
  TYPE: propertyTypeSchema.default("String"),
  STRUCTURE: z
    .preprocess(
      (val) => (typeof val === "string" ? val.toUpperCase() : val),
      propertyStructureSchema,
    )
    .default(CBS_PROPERTY_STRUCTURE.SINGLE),
  LENGTH: z.coerce.number().default(DEFAULT_PROPERTY_LENGTH),
  REQUIRED: z.boolean().nullish().transform(Boolean),
  /** The model a lookup field takes its values from. */
  MODELNAME: z.string().trim().toUpperCase().default(""),
});

/** One column; an `Array` column has its nested columns in `PROP`. */
export type ModelProperty = z.infer<typeof baseFieldSchema> & {
  PROP?: ModelProperty[];
};

export const modelPropertySchema: z.ZodType<ModelProperty> = baseFieldSchema.extend({
  PROP: z.lazy(() => z.array(modelPropertySchema)).optional(),
});

/** A new empty column with every default (the designer's "add column"). */
export function createModelProperty(
  sn: string,
  overrides: Partial<ModelProperty> = {},
): ModelProperty {
  return {
    SN: sn,
    NAME: "",
    TYPE: CBS_PROPERTY_TYPE.STRING,
    STRUCTURE: CBS_PROPERTY_STRUCTURE.SINGLE,
    LENGTH: DEFAULT_PROPERTY_LENGTH,
    REQUIRED: false,
    MODELNAME: "",
    ...overrides,
  };
}

/** How the core makes a new record ID: prefix, sequence length, and when the sequence resets (Day, Month, Year). */
const idDefSchema = z.object({
  IDPREFIX: z.string().default(""),
  SEQUENCELENGTH: z.union([z.number(), z.string()]).default(""),
  SEQUENCERESET: z.boolean().default(false),
  SEQRESETPERIOD: z.enum(["D", "M", "Y", ""]).default(""),
  IDPATTERN: z.string().default(""),
});

/**
 * `IDDEF` as the core stores it: a list of one, like every single (`S`) `Array` column. The core still
 * sends a plain object for the models saved before that rule; it is read as the list, which a save
 * then writes. A missing or empty one is one set of empty ID rules.
 */
const storedIdDefSchema = z.preprocess(
  (val) => {
    const list = Array.isArray(val) ? val : [val ?? {}];
    return list.length > 0 ? list : [{}];
  },
  z.tuple([idDefSchema]),
);

/**
 * The copies a model keeps besides `LIVE`: `[{ UNA: "UNA", HIS: "HIS", DEL: "DEL" }]`, without the
 * unticked ones. Text only: the core skips `true`, and a model without `UNA` saves without approval.
 * The plain list (`["UNA", "HIS"]`) is how the core still sends the models saved before this shape.
 */
const associatesSchema = z.array(z.union([z.record(z.string(), z.string()), z.string()]));

/** A `MODEL.DEFINITION` record: one table and its columns. */
export const modelConfigRecordSchema = z.object({
  _DEVBY: z.string().default(""),
  _DEVDATE: z.string().default(""),
  DESCRIPTION: z.string().min(1, "Description is required"),
  PREFIX: z.string().default(""),
  TABLENAME: z.string().min(1, "Table Name is required"),
  USERDEFINEID: z.boolean().default(false),
  /** Global (`G`) or one row set per branch (`B`). */
  ACCESS: z.enum(["G", "B"], "Table Type must be G (Global) or B (Branch)."),
  READONLY: z.boolean().default(false),
  SEARCHABLE: z.boolean().default(false),
  ASSOCIATES: associatesSchema.default([]),
  /** 0 (no authorization) to 9 on save. */
  AUTHLEVEL: storedAuthLevelSchema,
  SERVICEPATH: z.string().min(1, "Service Path is required"),
  IDDEF: storedIdDefSchema,
  PROPERTIES: z.array(modelPropertySchema).default([]),
  auditData: auditDataSchema,
});

export type ModelConfigRecord = z.infer<typeof modelConfigRecordSchema>;
