/** The save rules (PUT) of a CONFIG.FORM record, on top of its read schema. */
import { AUDIT_COLUMN, authLevelSchema, MAX_AUTH_LEVEL } from "./common-schema";
import { formConfigRecordSchema } from "./form-config-schema";
import type { FieldVisibilityCondition, FormElement } from "./form-engine-schema";
import { hasFieldOptions, isLookupParameter, parseLookupCondition } from "./form-parameter-schema";
import { CHOICE_WIDGETS } from "./form-widget-schema";
import { CBS_PROPERTY_TYPE } from "./model-config-schema";

const ROUTINE_GROUPS = [
  { key: "rtnValidate", label: "Validation Routine" },
  { key: "rtnBeforeAuth", label: "Before-Auth Routine" },
  { key: "rtnAfterAuth", label: "After-Auth Routine" },
] as const;

/** A form's level: a whole number from 1 to `MAX_AUTH_LEVEL` (0 is the model's "no authorization"). */
export const formAuthLevelSchema = authLevelSchema.min(1);

/** Condition targets are form fields (first path segment) or the record's audit block. */
const AUDIT_PATH_PREFIX = `${AUDIT_COLUMN}.`;

/** Every field a condition names, through nested `and` / `or`. */
function conditionTargets(condition: FieldVisibilityCondition): string[] {
  if ("and" in condition) return condition.and.flatMap(conditionTargets);
  if ("or" in condition) return condition.or.flatMap(conditionTargets);
  return [condition.field];
}

function isValidRegex(pattern: string): boolean {
  try {
    new RegExp(pattern);
    return true;
  } catch {
    return false;
  }
}

type Path = (string | number)[];

/** What the field checks share: how to report an issue and which rule targets exist. */
type FieldCheck = {
  issue: (path: Path, message: string) => void;
  isKnownTarget: (target: string) => boolean;
};

/**
 * The record schema plus the designer's save rules. Reads (GET) and holds stay on
 * `formConfigRecordSchema`, so a draft can be held before these rules pass (every placed field
 * still needs a name). Used by the FORM.CONFIG designer before saving and by `/api/proxy` on every
 * save (PUT) to CONFIG.FORM. Field names are already trimmed and non-empty (the read schema).
 */
export const formConfigSaveSchema = formConfigRecordSchema.superRefine((form, ctx) => {
  const issue = (path: Path, message: string) => ctx.addIssue({ code: "custom", path, message });

  if (!form.title.trim()) issue(["title"], "Form title is required");

  if (!formAuthLevelSchema.optional().safeParse(form.authNumber).success) {
    issue(
      ["authNumber"],
      `Authorization Level must be a whole number from 1 to ${MAX_AUTH_LEVEL}, or empty for the model's level`,
    );
  }

  for (const { key, label } of ROUTINE_GROUPS) {
    form.frmRoutine[key].forEach((routine, idx) => {
      if (!routine.routineName.trim()) {
        issue(
          ["frmRoutine", key, idx, "routineName"],
          `${label} #${idx + 1}: Routine Name is required`,
        );
      }
    });
  }

  const sections = form.frmElements.sections;
  if (sections.length === 0) {
    issue(["frmElements", "sections"], "Place at least one field on the form");
    return;
  }

  const fieldNames = new Set(sections.flatMap((s) => s.fields.map((f) => f.NAME.toLowerCase())));
  const check: FieldCheck = {
    issue,
    isKnownTarget: (target) =>
      target.startsWith(AUDIT_PATH_PREFIX) || fieldNames.has(target.split(".")[0].toLowerCase()),
  };

  const seenSectionIds = new Set<string>();
  const seenFieldNames = new Map<string, string>(); // lowercase name -> section display

  sections.forEach((section, sIdx) => {
    const secPath = ["frmElements", "sections", sIdx];
    const secDisplay =
      section.containerType === "field"
        ? "a loose field"
        : section.title?.trim() || `Section #${sIdx + 1}`;

    // Cards may be untitled (ghost cards); a tab needs a label for its strip
    if (section.containerType === "tab" && !section.title?.trim()) {
      issue([...secPath, "title"], "Tab Title is required");
    }
    if (seenSectionIds.has(section.id)) {
      issue([...secPath, "id"], `Section ID "${section.id}" is used by another section`);
    }
    seenSectionIds.add(section.id);
    if (section.fields.length === 0)
      issue([...secPath, "fields"], "At least one field is required");

    section.fields.forEach((field, fIdx) => {
      const fieldPath = [...secPath, "fields", fIdx];
      const lowerName = field.NAME.toLowerCase();
      const usedIn = seenFieldNames.get(lowerName);
      if (usedIn) {
        issue(
          [...fieldPath, "NAME"],
          `Duplicate field name "${field.NAME}" (already used in ${usedIn})`,
        );
      } else {
        seenFieldNames.set(lowerName, secDisplay);
      }

      checkFieldRules(field, fieldPath, field.NAME, check);
      checkInnerFields(field, fieldPath, field.NAME, check);
    });
  });
});

/**
 * Inner fields of an object group (`PROP`): the group keeps at least one, names are unique
 * within it, and each inner field meets the same rules as a top-level field.
 */
function checkInnerFields(
  group: FormElement,
  groupPath: Path,
  groupDisplay: string,
  check: FieldCheck,
): void {
  const inner = group.PROP;
  if (!inner) return;
  if (inner.length === 0) {
    check.issue([...groupPath, "PROP"], `Object group "${groupDisplay}" needs at least one field`);
    return;
  }
  const seen = new Set<string>();
  inner.forEach((child, idx) => {
    const childPath = [...groupPath, "PROP", idx];
    const display = `${groupDisplay}.${child.NAME}`;
    const lower = child.NAME.toLowerCase();
    if (seen.has(lower)) {
      check.issue(
        [...childPath, "NAME"],
        `Duplicate field "${child.NAME}" in object group "${groupDisplay}"`,
      );
    }
    seen.add(lower);
    checkFieldRules(child, childPath, display, check);
    checkInnerFields(child, childPath, display, check);
  });
}

/** Save rules of one field (top-level or inner): label, rule targets, options and ranges. */
function checkFieldRules(
  field: FormElement,
  fieldPath: Path,
  display: string,
  { issue, isKnownTarget }: FieldCheck,
): void {
  if (!field.LABEL?.trim()) issue([...fieldPath, "LABEL"], `Field "${display}" Label is required`);

  for (const key of ["VISIBLE_WHEN", "DISABLED_WHEN"] as const) {
    const condition = field[key];
    if (!condition) continue;
    for (const target of conditionTargets(condition)) {
      if (!isKnownTarget(target)) {
        issue(
          "field" in condition ? [...fieldPath, key, "field"] : [...fieldPath, key],
          `Field "${display}" ${key} points at unknown field "${target}"`,
        );
      }
    }
  }

  const onChangeTarget = field.ON_CHANGE?.target;
  if (onChangeTarget && !isKnownTarget(onChangeTarget)) {
    issue(
      [...fieldPath, "ON_CHANGE", "target"],
      `Field "${display}" ON_CHANGE points at unknown field "${onChangeTarget}"`,
    );
  }

  (field.CASCADE ?? []).forEach((rule, rIdx) => {
    for (const target of Object.keys(rule.set)) {
      if (!isKnownTarget(target)) {
        issue(
          [...fieldPath, "CASCADE", rIdx, "set"],
          `Field "${display}" CASCADE sets unknown field "${target}"`,
        );
      }
    }
  });

  const dateRange = field.DATE_CONFIG;
  if (
    dateRange?.minDateOffset !== undefined &&
    dateRange.maxDateOffset !== undefined &&
    dateRange.minDateOffset > dateRange.maxDateOffset
  ) {
    issue(
      [...fieldPath, "DATE_CONFIG", "minDateOffset"],
      `Field "${display}" earliest date offset is after its latest date offset`,
    );
  }

  if (
    field.WIDGET !== undefined &&
    CHOICE_WIDGETS.has(field.WIDGET) &&
    field.TYPE !== CBS_PROPERTY_TYPE.BOOLEAN &&
    !hasFieldOptions(field.PARAMETER, field.MODELNAME)
  ) {
    issue(
      [...fieldPath, "PARAMETER"],
      `Field "${display}" uses ${field.WIDGET} but has no options`,
    );
  }

  if (
    isLookupParameter(field.PARAMETER) &&
    parseLookupCondition(field.PARAMETER.condition) === null
  ) {
    issue(
      [...fieldPath, "PARAMETER", "condition"],
      `Field "${display}" lookup condition must look like category == 'VALUE'`,
    );
  }

  const rule = field.VALIDATION;
  if (rule?.min !== undefined && rule.max !== undefined && rule.min > rule.max) {
    issue(
      [...fieldPath, "VALIDATION", "min"],
      `Field "${display}" minimum (${rule.min}) is greater than its maximum (${rule.max})`,
    );
  }
  if (rule?.matches && !isValidRegex(rule.matches)) {
    issue(
      [...fieldPath, "VALIDATION", "matches"],
      `Field "${display}" pattern is not a valid regular expression`,
    );
  }
}
