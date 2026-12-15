/**
 * @fileoverview Data schemas for CBS Form Configuration (SC_FORM_CONFIG).
 * Defines the master form configuration entity, routine hooks, and the designer drag payloads.
 * Layout nodes (containers, sections) are canonically defined in form-engine-schema, and the save
 * rules in form-config-save-schema.
 *
 * @module lib/data-schemas/form-config-schema
 */

import { z } from "zod";
import { auditDataSchema } from "./common-schema";
import {
  containerConfigSchema,
  formContainerTypeSchema,
  formElementSchema,
  formElementsContainerSchema,
} from "./form-engine-schema";

/* ========================================================================== */
/* 1. ROUTINE HOOKS CONTRACT                                                  */
/* ========================================================================== */

const routineItemSchema = z.object({
  id: z.string().optional(),
  routineName: z.string().default(""),
  routineDescription: z.string().default(""),
});

const formRoutineSchema = z.object({
  rtnValidate: z.array(routineItemSchema).default([]),
  rtnBeforeAuth: z.array(routineItemSchema).default([]),
  rtnAfterAuth: z.array(routineItemSchema).default([]),
});

/* ========================================================================== */
/* 2. MASTER FORM CONFIG RECORD (SC_FORM_CONFIG)                              */
/* ========================================================================== */

export const formConfigRecordSchema = z.object({
  title: z.string().default(""),
  description: z.string().default("").optional(),
  // A cleared input ("") or null means the default level, never 0
  authNumber: z
    .preprocess((v) => (v === "" || v === null ? undefined : v), z.coerce.number().default(1))
    .optional(),
  frmRoutine: formRoutineSchema
    .default({
      rtnValidate: [],
      rtnBeforeAuth: [],
      rtnAfterAuth: [],
    })
    .optional(),
  frmElements: formElementsContainerSchema.default({ sections: [] }),
  auditData: auditDataSchema.optional(),
});
export type FormConfigRecord = z.infer<typeof formConfigRecordSchema>;
/** A form config as the core stores it (`frmElements.elements`); read into `FormConfigRecord`. */
export type StoredFormConfigRecord = z.input<typeof formConfigRecordSchema>;

/* ========================================================================== */
/* 3. DESIGNER DRAG PAYLOADS (native drag and drop inside SC.FORM.CONFIG)     */
/* ========================================================================== */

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
    containerType: formContainerTypeSchema,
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
