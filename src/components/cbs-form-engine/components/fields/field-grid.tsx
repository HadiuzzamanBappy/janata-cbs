/**
 * @fileoverview High-Density Section Field Grid Component
 * @module form-engine/field-grid
 *
 * Core Invariants:
 * - Arranges section fields across responsive Tailwind multi-column layouts.
 * - Evaluates reactive visibility (VISIBLE_WHEN) and disabled conditions (DISABLED_WHEN, DISABLED, FIXEDVALUE).
 * - Delegates grid classes and cell spans to getGridColsClass and getFieldColSpanClass.
 */

import { isRecordEditable } from "@/lib/cbs-access";
import {
  evaluateFieldCondition,
  getFieldColSpanClass,
  getFieldValue,
  getGridColsClass,
} from "@/lib/cbs-form-spec";
import { cn } from "@/lib/core-utils";
import { DEFAULT_FORM_DENSITY, type FormSection } from "@/lib/data-schemas";
import { CBS_EDIT_MODE, type CbsScreenMode } from "@/types";
import { FORM_DENSITY_CLASSES, useFormLayout } from "../form-layout-context";
import { UnifiedFieldFactory } from "./field-factory";

export interface FieldGridProps {
  section: FormSection;
  values: Record<string, unknown>;
  onChange: (key: string, value: unknown) => void;
  errors?: Record<string, string>;
  disabled?: boolean;
  mode?: CbsScreenMode;
  numCols: number;
}

export function FieldGrid({
  section,
  values,
  onChange,
  errors = {},
  disabled = false,
  mode = CBS_EDIT_MODE,
  numCols,
}: FieldGridProps) {
  const { density: rootDensity } = useFormLayout();
  const effectiveCols = numCols || section.columns || 1;
  const isViewMode = !isRecordEditable(mode);
  const effectiveDensity = section.containerConfig?.density || rootDensity || DEFAULT_FORM_DENSITY;
  const gridGapClass = isViewMode
    ? FORM_DENSITY_CLASSES[effectiveDensity].gridGapView
    : FORM_DENSITY_CLASSES[effectiveDensity].gridGap;

  return (
    <div className={cn("grid text-xs", gridGapClass, getGridColsClass(effectiveCols))}>
      {section.fields.map((field, idx) => {
        // 1. Evaluate reactive visibility
        if (field.VISIBLE_WHEN && !evaluateFieldCondition(field.VISIBLE_WHEN, values)) {
          return null;
        }

        // 2. Evaluate reactive disabled condition (a fixed value is never editable)
        const isFieldDisabled =
          disabled ||
          Boolean(field.DISABLED) ||
          Boolean(field.FIXEDVALUE) ||
          (field.DISABLED_WHEN ? evaluateFieldCondition(field.DISABLED_WHEN, values) : false);

        return (
          <div
            key={field.NAME || `${field.SN || "field"}-${idx}`}
            className={getFieldColSpanClass(effectiveCols, field.WIDTH, field.LENGTH, field.TYPE)}
          >
            <UnifiedFieldFactory
              field={field}
              value={getFieldValue(values, field.NAME)}
              onChange={onChange}
              error={errors[field.NAME]}
              disabled={isFieldDisabled}
              mode={mode}
              allValues={values}
              errors={errors}
            />
          </div>
        );
      })}
    </div>
  );
}
