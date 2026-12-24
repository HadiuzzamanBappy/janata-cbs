import {
  CBS_PARAMETER_TYPE,
  type FormConfigRecord,
  type FormElement,
  type FormSection,
  formConfigRecordSchema,
  isArrayLookup,
  isLookupParameter,
  lookupModelOf,
  type ModelConfigRecord,
  resolvePhysicalLength,
  resolvePhysicalStructure,
  staticOptionsOf,
  storedFormAuthLevelSchema,
} from "@/lib/data-schemas";
import { sanitizeModelConfigRecord } from "./model-config-parser";

export interface ParsedFormConfig {
  model: ModelConfigRecord;
  /** The stored layout; `null` when the core has none, which makes the form new. */
  form: FormConfigRecord | null;
}

/**
 * A form from its two records: the model (`MODEL.DEFINITION`, already parsed by the model query)
 * and its stored layout (`CONFIG.FORM`, the flat `data` of a `GET` reply; `null` when the core has
 * none). Every stored layout passed the proxy's save or hold check, so one that fails the read
 * schema came from outside the app and is fixed at the core; it is never treated as new, so a
 * blank draft can't overwrite it.
 */
export function parseFormConfig(
  model: ModelConfigRecord,
  formRecord: unknown,
): { success: true; data: ParsedFormConfig } | { success: false; error: string } {
  const cleanModel = sanitizeModelConfigRecord(model);
  if (formRecord == null) return { success: true, data: { model: cleanModel, form: null } };

  const layout = formConfigRecordSchema.safeParse(formRecord);
  if (!layout.success) {
    return { success: false, error: "The stored layout fails its schema: fix it at the core" };
  }
  return {
    success: true,
    data: { model: cleanModel, form: sanitizeFormConfigRecord(layout.data) },
  };
}

/* -------------------------------------------------------------------------- */
/* The layout for the wire, the designer and the compiler                     */
/* -------------------------------------------------------------------------- */

const TEXT_OVERRIDES = ["ENRICHTEXT", "FIXEDVALUE", "DEFAULTVALUE"] as const;
const SECTION_STRINGS = ["title", "description", "groupId", "groupTitle"] as const;

/**
 * One field for database persistence and wire JSON output:
 * - Removes client-only identifiers (`id: "f_..."`); the SN is kept as given (empty stays empty)
 * - Omits unset overrides and default false flags (`REQUIRED: false`, `DISABLED: false`): a form
 *   can only tighten the model's `REQUIRED`; keeps any set `WIDTH`
 * - Omits an empty LABEL and empty text overrides
 */
function sanitizeFormElement(field: FormElement): FormElement {
  const { id: _clientId, ...cleanField } = field as FormElement & { id?: string };
  const { TYPE } = cleanField;

  const sanitized: FormElement = {
    SN: cleanField.SN,
    NAME: cleanField.NAME.trim(),
    // An unset label stays unset: the save rules require one, and runtime derives it from NAME
    ...(cleanField.LABEL?.trim() ? { LABEL: cleanField.LABEL.trim() } : {}),
    TYPE,
    STRUCTURE: resolvePhysicalStructure(TYPE, undefined, cleanField.STRUCTURE),
    LENGTH: resolvePhysicalLength(TYPE, cleanField.LENGTH),
  };

  if (cleanField.REQUIRED) sanitized.REQUIRED = true;
  if (cleanField.DISABLED) sanitized.DISABLED = true;
  // Kept whenever set: an unset width is derived from LENGTH on load, so "md" is not a default
  if (cleanField.WIDTH) sanitized.WIDTH = cleanField.WIDTH;
  if (cleanField.WIDGET) sanitized.WIDGET = cleanField.WIDGET;
  const modelName = cleanField.MODELNAME?.trim().toUpperCase();
  if (modelName) sanitized.MODELNAME = modelName;

  for (const key of TEXT_OVERRIDES) {
    const text = cleanField[key]?.trim();
    if (text) sanitized[key] = text;
  }

  const target = cleanField.ON_CHANGE?.target.trim();
  if (cleanField.ON_CHANGE && target) {
    const { action, delimiter } = cleanField.ON_CHANGE;
    sanitized.ON_CHANGE = { target, action, ...(delimiter ? { delimiter } : {}) };
  }

  if (cleanField.VALIDATION) {
    const v = cleanField.VALIDATION;
    const cleanVal: Partial<typeof v> = {};
    if (v.matches?.trim()) cleanVal.matches = v.matches.trim();
    if (v.message?.trim()) cleanVal.message = v.message.trim();
    // A number input can hand over text: only a number is a bound
    if (typeof v.min === "number") cleanVal.min = v.min;
    if (typeof v.max === "number") cleanVal.max = v.max;
    if (Object.keys(cleanVal).length > 0) {
      sanitized.VALIDATION = cleanVal as typeof v;
    }
  }

  const p = cleanField.PARAMETER;
  const lookupModel = lookupModelOf(p);
  const options = staticOptionsOf(p);
  if (isLookupParameter(p) && lookupModel) {
    // recordId / arrayField only mean something on an array lookup
    const keep = (key: "recordId" | "arrayField" | "displayField" | "condition" | "codeField") => {
      const value = p[key]?.trim();
      return value ? { [key]: value } : {};
    };
    sanitized.PARAMETER = {
      type: p.type,
      modelName: lookupModel,
      data: [],
      ...(isArrayLookup(p) ? { ...keep("recordId"), ...keep("arrayField") } : {}),
      ...keep("displayField"),
      ...keep("condition"),
      ...keep("codeField"),
    };
  } else if (options.length > 0) {
    sanitized.PARAMETER = {
      type: CBS_PARAMETER_TYPE.OPTIONS,
      data: options.map((opt) => ({ code: String(opt.code), label: opt.label })),
    };
  }

  if (cleanField.NUMBER_CONFIG) sanitized.NUMBER_CONFIG = cleanField.NUMBER_CONFIG;
  if (cleanField.RATE_CONFIG) sanitized.RATE_CONFIG = cleanField.RATE_CONFIG;
  if (cleanField.DATE_CONFIG) sanitized.DATE_CONFIG = cleanField.DATE_CONFIG;
  if (cleanField.BOOLEAN_CONFIG) sanitized.BOOLEAN_CONFIG = cleanField.BOOLEAN_CONFIG;

  if (cleanField.VISIBLE_WHEN) sanitized.VISIBLE_WHEN = cleanField.VISIBLE_WHEN;
  if (cleanField.DISABLED_WHEN) sanitized.DISABLED_WHEN = cleanField.DISABLED_WHEN;
  if (cleanField.TRANSFORM) sanitized.TRANSFORM = cleanField.TRANSFORM;
  if (cleanField.CASCADE?.length) sanitized.CASCADE = cleanField.CASCADE;
  if (cleanField.PROP?.length) {
    sanitized.PROP = cleanField.PROP.map((sub) => sanitizeFormElement(sub));
  }

  return sanitized;
}

/**
 * One card or tab for sparse persistence: empty texts and false flags omitted, every field
 * cleaned. An unset column count is written as 1 (D20).
 */
function sanitizeFormSection(section: FormSection): FormSection {
  const sanitized: Omit<FormSection, "fields"> = {
    id: section.id,
    containerType: section.containerType,
    columns: section.columns || 1,
  };

  for (const key of SECTION_STRINGS) {
    const text = section[key]?.trim();
    if (text) sanitized[key] = text;
  }
  if (section.collapsible) sanitized.collapsible = true;
  if (section.isCollapsed) sanitized.isCollapsed = true;
  if (section.containerConfig) sanitized.containerConfig = section.containerConfig;

  return { ...sanitized, fields: section.fields.map((field) => sanitizeFormElement(field)) };
}

/**
 * Moves each tab group's tabs up to its first tab, so the stored order is the rendered order
 * (`buildRenderBlocks` groups tabs by `groupId`, untitled-group tabs together).
 */
function groupTabsTogether(sections: FormSection[]): FormSection[] {
  const groups = new Map<string, FormSection[]>();
  const ordered: (FormSection | FormSection[])[] = [];
  for (const section of sections) {
    if (section.containerType !== "tab") {
      ordered.push(section);
      continue;
    }
    const key = section.groupId?.trim() ?? "";
    const group = groups.get(key);
    if (group) {
      group.push(section);
    } else {
      const created = [section];
      groups.set(key, created);
      ordered.push(created);
    }
  }
  return ordered.flat();
}

type FormRoutines = FormConfigRecord["frmRoutine"]["rtnValidate"];

/** Routines with a name; a blank row in the designer is dropped. */
const namedRoutines = (routines: FormRoutines): FormRoutines =>
  routines.filter((routine) => routine.routineName.trim());

/**
 * The record ready for the wire, and as the designer and compiler read it: every record-level key
 * written (an empty title, description or routine list too) except a cleared auth level, tabs
 * grouped, and sections and fields sparse (unset there, as for the auth level, means "use the
 * model's value").
 */
export function sanitizeFormConfigRecord(record: FormConfigRecord): FormConfigRecord {
  const { frmRoutine, frmElements } = record;
  const authNumber = storedFormAuthLevelSchema.parse(record.authNumber);
  return {
    title: record.title.trim(),
    description: record.description.trim(),
    ...(authNumber === undefined ? {} : { authNumber }),
    ...(record.auditData ? { auditData: record.auditData } : {}),
    frmRoutine: {
      rtnValidate: namedRoutines(frmRoutine.rtnValidate),
      rtnBeforeAuth: namedRoutines(frmRoutine.rtnBeforeAuth),
      rtnAfterAuth: namedRoutines(frmRoutine.rtnAfterAuth),
    },
    frmElements: {
      ...(frmElements.layout ? { layout: frmElements.layout } : {}),
      ...(frmElements.density ? { density: frmElements.density } : {}),
      sections: groupTabsTogether(frmElements.sections).map((section) =>
        sanitizeFormSection(section),
      ),
    },
  };
}

/**
 * The record in its stored shape: `frmElements.sections` becomes the ordered `elements` list, a
 * loose (`"field"`) section written as its bare field(s) and every card or tab as itself. Shape only,
 * in the same order, so a save-rule issue still points at the designer's section and field.
 */
export function toStoredFormConfig(record: FormConfigRecord): Record<string, unknown> {
  const { frmElements, ...rest } = record;
  const { sections, ...layout } = frmElements;
  const elements = sections.flatMap<FormElement | FormSection>((section) =>
    section.containerType === "field" ? section.fields : [section],
  );
  return { ...rest, frmElements: { ...layout, elements } };
}

/** What a save and a hold (PUT) send: the clean, sparse record in its stored shape. */
export function serializeFormConfigRecord(record: FormConfigRecord): Record<string, unknown> {
  return toStoredFormConfig(sanitizeFormConfigRecord(record));
}
