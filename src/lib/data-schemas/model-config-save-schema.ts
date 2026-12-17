/**
 * What a save to `MODEL.DEFINITION` must meet. Two checks, both run by the model screen before
 * saving and again by `/api/proxy`: `modelConfigSaveSchema` (the model is valid on its own) and
 * `savedModelIssues` (the save doesn't break the table already stored).
 */

import type { z } from "zod";
import { authLevelSchema, MAX_AUTH_LEVEL, SERVICE_NAME_PATTERN } from "./common-schema";
import {
  CBS_PROPERTY_TYPE,
  FIXED_PROPERTY_LENGTHS,
  type ModelConfigRecord,
  type ModelProperty,
  modelConfigRecordSchema,
  type PropertyType,
  resolvePhysicalLength,
  resolvePhysicalStructure,
} from "./model-config-schema";

const TABLE_NAME_PATTERN = /^[A-Z][A-Z0-9_.]*$/;
const MODEL_ACCESS_CODES: readonly string[] = ["G", "B"];
const MODEL_NAME_PATTERN = /^[A-Z0-9_.]+$/;

const isPositiveInteger = (v: unknown): boolean => Number.isInteger(Number(v)) && Number(v) > 0;

/** A name as the database compares it: trimmed, upper case. */
const upper = (v: unknown): string =>
  String(v ?? "")
    .trim()
    .toUpperCase();

/** Only `String` and `Number` columns may take their values from another model (`MODELNAME`). */
const canLinkModel = (type: PropertyType): boolean =>
  type === CBS_PROPERTY_TYPE.STRING || type === CBS_PROPERTY_TYPE.NUMBER;

/**
 * The rules for a list of columns (a model's, or an Array column's sub-columns): unique names, a
 * length above 0 where the type has no fixed length, `MODELNAME` only where allowed and well formed,
 * at least one sub-column on an Array and none elsewhere, and no Array inside an Array.
 */
function checkProperties(
  props: ModelProperty[],
  basePath: (string | number)[],
  ctx: z.RefinementCtx,
  parentName?: string,
): void {
  const seen = new Set<string>();
  props.forEach((prop, idx) => {
    const label = prop.NAME || `#${prop.SN}`;
    const issue = (key: string, message: string) =>
      ctx.addIssue({ code: "custom", message, path: [...basePath, idx, key] });

    const name = upper(prop.NAME);
    if (name && seen.has(name)) {
      issue(
        "NAME",
        parentName
          ? `Duplicate sub-property name "${prop.NAME}" in "${parentName}".`
          : `Duplicate column name "${prop.NAME}". Each property must have a unique name.`,
      );
    }
    seen.add(name);

    if (FIXED_PROPERTY_LENGTHS[prop.TYPE] === undefined && !isPositiveInteger(prop.LENGTH)) {
      issue("LENGTH", `Property "${label}" needs a length greater than 0.`);
    }

    const modelName = prop.MODELNAME;
    if (modelName && !canLinkModel(prop.TYPE)) {
      issue(
        "MODELNAME",
        `Property "${label}" cannot define MODELNAME. MODELNAME is supported only on String and Number properties.`,
      );
    } else if (modelName && !MODEL_NAME_PATTERN.test(modelName)) {
      issue(
        "MODELNAME",
        `Property "${label}" has invalid MODELNAME "${modelName}". Use uppercase letters, digits, dots or underscores.`,
      );
    }

    const isArray = prop.TYPE === CBS_PROPERTY_TYPE.ARRAY;
    if (parentName) {
      if (isArray) {
        issue(
          "TYPE",
          `Sub-property "${label}" cannot be of type Array. Nested arrays are not supported.`,
        );
      }
      return;
    }
    const hasSubProps = Boolean(prop.PROP?.length);
    if (isArray && !hasSubProps) {
      issue("PROP", `Array property "${label}" must define at least one sub-property.`);
    } else if (!isArray && hasSubProps) {
      issue("PROP", `Property "${label}" of type ${prop.TYPE} cannot have sub-properties.`);
    } else if (isArray) {
      checkProperties(prop.PROP ?? [], [...basePath, idx, "PROP"], ctx, label);
    }
  });
}

/**
 * ① The model is valid on its own: the read schema plus the save rules. Reads and holds use the
 * plain `modelConfigRecordSchema`, so a draft can be held before these rules pass (it still needs
 * what the read schema requires).
 */
export const modelConfigSaveSchema = modelConfigRecordSchema.superRefine((data, ctx) => {
  const issue = (path: (string | number)[], message: string) =>
    ctx.addIssue({ code: "custom", message, path });

  if (!TABLE_NAME_PATTERN.test(data.TABLENAME)) {
    issue(
      ["TABLENAME"],
      "Table Name must be uppercase letters, digits, dots or underscores (e.g. ACCOUNT, USER.MGT).",
    );
  }
  if (!MODEL_ACCESS_CODES.includes(data.ACCESS)) {
    issue(["ACCESS"], "Table Type must be G (Global) or B (Branch).");
  }
  if (!SERVICE_NAME_PATTERN.test(data.SERVICEPATH)) {
    issue(
      ["SERVICEPATH"],
      "Service Path must be a service name: letters and digits (e.g. default, finxurm).",
    );
  }
  // Same range as a request's `authLevel`: a higher level could never be authorized
  if (!authLevelSchema.safeParse(data.AUTHLEVEL).success) {
    issue(
      ["AUTHLEVEL"],
      `Authorization Level must be a whole number from 0 to ${MAX_AUTH_LEVEL} (0 = no authorization).`,
    );
  }
  const sequenceLength = data.IDDEF.SEQUENCELENGTH;
  if (sequenceLength !== "" && !isPositiveInteger(sequenceLength)) {
    issue(["IDDEF", "SEQUENCELENGTH"], "Sequence Length must be a whole number greater than 0.");
  }
  if (data.PROPERTIES.length === 0) {
    issue(
      ["PROPERTIES"],
      "At least one column/property must be configured in the data dictionary.",
    );
  }
  checkProperties(data.PROPERTIES, ["PROPERTIES"], ctx);
});

/** One way a save would break the stored table; `path` is the form path, as a Zod issue's. */
export interface SavedModelIssue {
  readonly path: (string | number)[];
  readonly message: string;
}

/** A column as the database sees it, normalized the way `sanitizeModelConfigRecord` writes it. */
function physicalColumn(prop: ModelProperty) {
  return {
    type: prop.TYPE,
    structure: resolvePhysicalStructure(prop.TYPE, prop.STRUCTURE),
    length: resolvePhysicalLength(prop.TYPE, prop.LENGTH),
    modelName: canLinkModel(prop.TYPE) ? upper(prop.MODELNAME) : "",
    required: Boolean(prop.REQUIRED),
  };
}

/** Saved columns are matched by name (any case): that is what the stored table knows them by. */
function checkSavedColumns(
  next: readonly ModelProperty[],
  saved: readonly ModelProperty[],
  basePath: (string | number)[],
  issues: SavedModelIssue[],
): void {
  const byName = new Map(next.map((prop, idx) => [upper(prop.NAME), idx]));
  for (const old of saved) {
    const name = String(old.NAME ?? "").trim();
    if (!name) continue;
    const idx = byName.get(upper(name));
    if (idx === undefined) {
      issues.push({
        path: basePath,
        message: `Saved column "${name}" can't be removed or renamed.`,
      });
      continue;
    }
    const add = (key: string, message: string) =>
      issues.push({ path: [...basePath, idx, key], message });
    const was = physicalColumn(old);
    const now = physicalColumn(next[idx]);

    if (now.type !== was.type) {
      add("TYPE", `Saved column "${name}" can't change type (saved as ${was.type}).`);
      continue;
    }
    if (now.structure !== was.structure) {
      add(
        "STRUCTURE",
        `Saved column "${name}" can't change structure (saved as ${was.structure}).`,
      );
    }
    if (now.length < was.length) {
      add("LENGTH", `Length of "${name}" can't be shorter than the saved ${was.length}.`);
    }
    if (now.modelName !== was.modelName) {
      add(
        "MODELNAME",
        `Saved column "${name}" can't change its linked model (saved as "${was.modelName}").`,
      );
    }
    if (now.required && !was.required) {
      add(
        "REQUIRED",
        `Saved optional column "${name}" can't become required: stored rows may be empty.`,
      );
    }
    if (now.type === CBS_PROPERTY_TYPE.ARRAY) {
      checkSavedColumns(next[idx].PROP ?? [], old.PROP ?? [], [...basePath, idx, "PROP"], issues);
    }
  }
}

/**
 * ② The save keeps the table already stored: the table name and prefix stay, and every saved
 * column (and sub-column) keeps its name, type, structure and linked model, a length that only
 * grows, and no new "required". The screen checks against the record it loaded, `/api/proxy`
 * against the live model.
 */
export function savedModelIssues(
  next: ModelConfigRecord,
  saved: ModelConfigRecord,
): SavedModelIssue[] {
  const issues: SavedModelIssue[] = [];
  if (upper(next.TABLENAME) !== upper(saved.TABLENAME)) {
    issues.push({
      path: ["TABLENAME"],
      message: `Table Name can't change once created (saved as ${saved.TABLENAME}).`,
    });
  }
  if (upper(next.PREFIX) !== upper(saved.PREFIX)) {
    issues.push({
      path: ["PREFIX"],
      message: `Table Prefix can't change once created (saved as "${saved.PREFIX ?? ""}").`,
    });
  }
  // `saved` still arrives unparsed (D9), so its keys are guarded
  checkSavedColumns(next.PROPERTIES, saved.PROPERTIES ?? [], ["PROPERTIES"], issues);
  return issues;
}
