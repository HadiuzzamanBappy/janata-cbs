/**
 * A CONFIG.FORM record (one designed form) and the drag payloads of its designer. The layout is in
 * form-engine-schema, the save rules in form-config-save-schema.
 */
import { z } from "zod";
import { auditDataSchema } from "./common-schema";
import {
  containerConfigSchema,
  formContainerTypeSchema,
  formElementSchema,
  formElementsContainerSchema,
} from "./form-engine-schema";

/** One core routine to run; the core looks it up by `routineName`. */
const routineItemSchema = z.object({
  routineName: z.string().default(""),
  routineDescription: z.string().default(""),
});

/** The routines run before save (`rtnValidate`), before authorize and after authorize. */
const formRoutineSchema = z.object({
  rtnValidate: z.array(routineItemSchema).default([]),
  rtnBeforeAuth: z.array(routineItemSchema).default([]),
  rtnAfterAuth: z.array(routineItemSchema).default([]),
});

export const formConfigRecordSchema = z.object({
  title: z.string().default(""),
  description: z.string().default(""),
  /** The form's authorization level; unset or a cleared input ("" or null) is 1, never 0. */
  authNumber: z.preprocess(
    (v) => (v === "" || v === null ? undefined : v),
    z.coerce.number().default(1),
  ),
  frmRoutine: formRoutineSchema.prefault({}),
  frmElements: formElementsContainerSchema.default({ sections: [] }),
  auditData: auditDataSchema.optional(),
});
export type FormConfigRecord = z.infer<typeof formConfigRecordSchema>;
/** A form config as the core stores it (`frmElements.elements`); read into `FormConfigRecord`. */
export type StoredFormConfigRecord = z.input<typeof formConfigRecordSchema>;

/**
 * What a designer drag carries. Read back from `dataTransfer`, which any window can fill, so every
 * drop is parsed with this schema before it touches the layout.
 * - `palette-variable`: a model field (or object group) from the palette.
 * - `palette-container`: a card or tab group preset from the palette.
 * - `canvas-tab`: a tab dragged out of its strip.
 */
export const designerDragPayloadSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("palette-variable"), element: formElementSchema }),
  z.strictObject({
    type: z.literal("palette-container"),
    containerType: formContainerTypeSchema.exclude(["field"]),
    title: z.string().optional(),
    groupTitle: z.string().optional(),
    columns: z.number().int().min(1).max(4).optional(),
    containerConfig: containerConfigSchema.optional(),
  }),
  z.strictObject({
    type: z.literal("canvas-tab"),
    sectionId: z.string().min(1),
    groupId: z.string().min(1),
    title: z.string().optional(),
    groupTitle: z.string().optional(),
  }),
]);
export type DesignerDragPayload = z.infer<typeof designerDragPayloadSchema>;
