import {
  type FilterCriteriaMap,
  type INQSelectField,
  INQUIRY_BRANCH_FIELD,
  type InquiryConfigRecord,
  type InquiryOperatorCriterion,
  type InquiryQueryCriterion,
  isOperandAllowed,
  parseFixedSelection,
  type SelectionOperand,
} from "@/lib/data-schemas";

/** The operand a filter runs with: the designer's when it is locked, otherwise the operator's. */
function effectiveOperand(field: INQSelectField, requested: SelectionOperand): SelectionOperand {
  return field.selectFieldOperatorFixed.trim() ? field.selectFieldOperator : requested;
}

/**
 * The criteria screen's starting state: each filter's configured default value and operand.
 */
export function buildDefaultCriteria(fields: readonly INQSelectField[] = []): FilterCriteriaMap {
  const criteria: FilterCriteriaMap = {};
  for (const f of fields) {
    if (!f.selectFieldName.trim()) continue;
    criteria[f.selectFieldName] = { value: f.selectFieldValue, operand: f.selectFieldOperator };
  }
  return criteria;
}

/**
 * The operator's filter values as the browser sends them (`data.queryString` of GET + Q): one entry per
 * configured filter that has a value, in config order, with a locked operand kept as configured.
 * Keys that aren't a configured filter are never sent. Branch and fixed selection are not here:
 * `/api/proxy` adds them from the saved inquiry (`composeInquiryQuery`).
 */
export function serializeCriteriaToWire(
  criteria: FilterCriteriaMap,
  fields: readonly INQSelectField[],
): InquiryOperatorCriterion[] {
  const result: InquiryOperatorCriterion[] = [];
  for (const field of fields) {
    const name = field.selectFieldName.trim();
    const crit = criteria[field.selectFieldName];
    const value = crit?.value.trim() ?? "";
    if (!name || !value) continue;
    result.push({
      selectFieldName: name,
      selectFieldOperator: effectiveOperand(field, crit.operand),
      selectFieldValue: value,
    });
  }
  return result;
}

type ComposedInquiryQuery =
  | { readonly ok: true; readonly queryData: InquiryQueryCriterion[] }
  | { readonly ok: false; readonly error: string };

const refuse = (error: string): ComposedInquiryQuery => ({ ok: false, error });

/** The two values of a "Between" (`from,to`), or null when it doesn't have exactly two. */
function rangeOf(value: string): [string, string] | null {
  const [from, to, ...rest] = value.split(",").map((part) => part.trim());
  return from && to && rest.length === 0 ? [from, to] : null;
}

/** One condition of a search as the core reads it (`data.queryData` of `GET` + `Q`). */
interface CoreQueryCriterion extends Omit<InquiryQueryCriterion, "queryValue"> {
  /** A list of two values for `bt` */
  readonly queryValue: string | readonly [string, string];
}

/**
 * The conditions with the core's operators. It has no `rg`, `ct`, `sw` or `ew`: "Between" is `bt`
 * with a list of two values, and the text patterns are `lk`, whose wildcard is `%` (the screen's is
 * `*`). The core has no way to escape a `%` or `_` in the text, so there they match anything.
 */
export function toCoreQueryData(
  conditions: readonly InquiryQueryCriterion[],
): CoreQueryCriterion[] {
  return conditions.map((condition) => {
    const { queryOperator, queryValue } = condition;
    const like = (pattern: string) => ({
      ...condition,
      queryOperator: "lk",
      queryValue: pattern,
    });
    switch (queryOperator) {
      case "rg":
        return { ...condition, queryOperator: "bt", queryValue: rangeOf(queryValue) ?? queryValue };
      case "ct":
        return like(`%${queryValue}%`);
      case "sw":
        return like(`${queryValue}%`);
      case "ew":
        return like(`%${queryValue}`);
      case "lk":
        return like(queryValue.replaceAll("*", "%"));
      default:
        return condition;
    }
  });
}

/** One condition as the proxy sends it on: field, lowercase operand, value. */
const toQueryCriterion = (c: InquiryOperatorCriterion): InquiryQueryCriterion => ({
  queryField: c.selectFieldName,
  queryOperator: c.selectFieldOperator.toLowerCase(),
  queryValue: c.selectFieldValue,
});

/**
 * Server side of an inquiry run: its `queryData` (`queryField`, lowercase `queryOperator`,
 * `queryValue`; `toCoreQueryData` gives the core's operators), built from the saved inquiry and the operator's filters, in this order: the
 * branch filter (branch-wise inquiries, pinned to the session branch), the fixed selection, then
 * the operator's filters. It refuses (never drops) anything that could widen the result: an invalid fixed selection, a filter the inquiry doesn't
 * define, a filter the fixed selection or the branch already sets, a changed locked operand, a
 * pattern operand on a non-text filter, a "Between" without two values, or a missing required filter.
 */
export function composeInquiryQuery(
  config: InquiryConfigRecord,
  criteria: readonly InquiryOperatorCriterion[],
  sessionBranch: string,
): ComposedInquiryQuery {
  const info = config.INQInfo;
  const branchKey = INQUIRY_BRANCH_FIELD.toLowerCase();
  const keyOf = (name: string) => name.trim().toLowerCase();

  const fixed = parseFixedSelection(info.fixedSelection);
  if (fixed.invalid.length > 0) {
    return refuse(`Inquiry fixed selection is invalid: ${fixed.invalid.join("; ")}`);
  }
  const fixedKeys = new Set(fixed.criteria.map((c) => keyOf(c.selectFieldName)));
  if (info.showBranchWise && fixedKeys.has(branchKey)) {
    return refuse(`A branch-wise inquiry can't fix "${INQUIRY_BRANCH_FIELD}" in its selection`);
  }
  const branch = sessionBranch.trim();
  if (info.showBranchWise && !branch) return refuse("The session has no branch to filter on");

  const fields = new Map(config.INQSelectField.map((f) => [keyOf(f.selectFieldName), f]));
  const sent = new Set<string>();
  const operatorCriteria: InquiryOperatorCriterion[] = [];
  for (const crit of criteria) {
    const key = keyOf(crit.selectFieldName);
    const field = fields.get(key);
    if (!field) return refuse(`"${crit.selectFieldName}" is not a filter of this inquiry`);
    if (sent.has(key)) return refuse(`Filter "${field.selectFieldName}" was sent twice`);
    if (fixedKeys.has(key)) return refuse(`"${field.selectFieldName}" is fixed by the inquiry`);
    if (info.showBranchWise && key === branchKey) {
      return refuse("The branch filter of a branch-wise inquiry comes from your session");
    }
    if (
      field.selectFieldOperatorFixed.trim() &&
      crit.selectFieldOperator !== field.selectFieldOperator
    ) {
      return refuse(
        `The operator of "${field.selectFieldName}" is locked to ${field.selectFieldOperator}`,
      );
    }
    if (!isOperandAllowed(field.selectFieldType, crit.selectFieldOperator)) {
      return refuse(`Operator ${crit.selectFieldOperator} works only on text filters`);
    }
    sent.add(key);
    operatorCriteria.push({
      selectFieldName: field.selectFieldName.trim(),
      selectFieldOperator: crit.selectFieldOperator,
      selectFieldValue: crit.selectFieldValue.trim(),
    });
  }

  const missing = config.INQSelectField.filter(
    (f) => f.selectFieldRequired && !sent.has(keyOf(f.selectFieldName)),
  );
  if (missing.length > 0) {
    return refuse(
      `Required filter missing: ${missing.map((f) => f.selectFieldDisplay || f.selectFieldName).join(", ")}`,
    );
  }

  const badRange = [...fixed.criteria, ...operatorCriteria].find(
    (c) => c.selectFieldOperator === "RG" && !rangeOf(c.selectFieldValue),
  );
  if (badRange) {
    return refuse(`"${badRange.selectFieldName}" is a Between: give two values, from,to`);
  }

  const branchCriteria: InquiryOperatorCriterion[] = info.showBranchWise
    ? [
        {
          selectFieldName: INQUIRY_BRANCH_FIELD,
          selectFieldOperator: "EQ",
          selectFieldValue: branch,
        },
      ]
    : [];
  return {
    ok: true,
    queryData: [...branchCriteria, ...fixed.criteria, ...operatorCriteria].map(toQueryCriterion),
  };
}
