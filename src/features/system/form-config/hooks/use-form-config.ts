/**
 * @fileoverview Main state management and command workflow hook for FORM.CONFIG.
 * Coordinates persistence, model schema fetching, validation, operations, and screen lifecycle.
 *
 * @module features/system/form-config/hooks/use-form-config
 */

"use client";

import { useQueryClient } from "@tanstack/react-query";
import * as React from "react";
import {
  type RecordReadResult,
  toastValidationIssues,
  useRecordEditor,
} from "@/components/cbs-screen";
import { toast } from "@/components/ui/toast";
import { cbs, cbsQueries } from "@/lib/cbs-client";
import { serializeFormConfigRecord } from "@/lib/data-parsers";
import type { FormDensity, FormLayout, FormSection, ModelConfigRecord } from "@/lib/data-schemas";
import type { CbsOpenFunction } from "@/types";
import { readFormRecords } from "./fc-record-read";
import { type FormConfigValidationError, validateFormConfig } from "./fc-validation";
import { useFcFieldOps } from "./use-fc-field-ops";
import { createInitialDraft, useFormConfigPersistence } from "./use-fc-persistence";
import { useFcSectionOps } from "./use-fc-section-ops";

export type { FormConfigValidationError };

/** The form-wide layout settings the designer canvas edits. */
export interface FormRootPatch {
  layout?: FormLayout;
  density?: FormDensity;
}

export function useFormConfig(tabId?: string) {
  const persistence = useFormConfigPersistence(tabId);
  const { recordId, setRecordId, formData, setFormData, hydrate, reset } = persistence;

  const queryClient = useQueryClient();
  const [selectedSectionId, setSelectedSectionId] = React.useState<string | null>(null);
  const [selectedFieldId, setSelectedFieldId] = React.useState<string | null>(null);
  const [targetModelRecord, setTargetModelRecord] = React.useState<ModelConfigRecord | null>(null);
  const [validationErrors, setValidationErrors] = React.useState<FormConfigValidationError[]>([]);
  const [rawRecord, setRawRecord] = React.useState<unknown>(undefined);

  // The latest sections, for operations that make an id or a field before updating
  const sectionsRef = React.useRef<FormSection[]>([]);
  React.useLayoutEffect(() => {
    sectionsRef.current = formData.frmElements?.sections ?? [];
  }, [formData.frmElements?.sections]);
  const readSections = React.useCallback(() => sectionsRef.current, []);

  const sectionOps = useFcSectionOps(
    setFormData,
    setSelectedSectionId,
    setSelectedFieldId,
    readSections,
  );
  const fieldOps = useFcFieldOps(
    setFormData,
    setSelectedFieldId,
    setSelectedSectionId,
    readSections,
  );

  // A form ID is `<MODEL>,<VERSION>`: its model key is the part before the comma (never the
  // model's TABLENAME, which can differ, e.g. USER.MGT vs USER_MGT)
  const modelKey = recordId.split(",")[0].trim().toUpperCase();

  const updateFormRoot = React.useCallback(
    (patch: FormRootPatch) => {
      setFormData((prev) => ({
        ...prev,
        frmElements: {
          ...prev.frmElements,
          sections: prev.frmElements?.sections || [],
          ...(patch.layout !== undefined ? { layout: patch.layout } : {}),
          ...(patch.density !== undefined ? { density: patch.density } : {}),
        },
      }));
    },
    [setFormData],
  );

  /** A new layout: the empty draft (the model was read with the miss). */
  const startNew = React.useCallback(() => {
    hydrate(createInitialDraft());
    setSelectedSectionId(null);
    setSelectedFieldId(null);
  }, [hydrate]);

  const resetToIdle = React.useCallback(() => {
    setSelectedSectionId(null);
    setSelectedFieldId(null);
    setValidationErrors([]);
    setTargetModelRecord(null);
    setRawRecord(undefined);
    reset();
  }, [reset]);

  /** The model and the layout; a stored layout that can't be read is never replaced by a draft. */
  const read = React.useCallback(
    async (id: string, recordFunction: CbsOpenFunction): Promise<RecordReadResult> => {
      const records = await readFormRecords(queryClient, id, recordFunction);
      if (!records.ok) return { result: "failed", message: records.message };
      const { model, form } = records.parsed;
      setTargetModelRecord(model);
      setRawRecord(records.raw);
      setValidationErrors([]);
      if (!form) return { result: "missing", newId: records.newId };
      setRecordId(id);
      hydrate(form);
      setSelectedSectionId(null);
      setSelectedFieldId(null);
      return { result: "found" };
    },
    [hydrate, setRecordId, queryClient],
  );

  /** Shows the checklist and warns on issues. Returns true when the draft is valid. */
  const runValidation = React.useCallback(() => {
    const issues = validateFormConfig(formData, targetModelRecord);
    setValidationErrors(issues);
    if (issues.length > 0) toastValidationIssues(issues.length);
    return issues.length === 0;
  }, [formData, targetModelRecord]);

  const handleValidate = React.useCallback(() => {
    if (!runValidation()) return;
    toast.add({
      title: "Validation Passed",
      description: "Form layout configuration is completely valid",
      type: "success",
    });
  }, [runValidation]);

  // Every cached operational form is rebuilt
  const onSuccess = React.useCallback(
    () => void queryClient.invalidateQueries({ queryKey: cbsQueries.formConfig.schemaRootKey }),
    [queryClient],
  );

  // A carried-in new layout is read too, since the palette needs its model; its draft survives that
  // first read (`useCbsPersistence`)
  const editor = useRecordEditor({
    title: "CONFIG.FORM",
    payloads: cbs.formConfig,
    persistence,
    read,
    startNew,
    resetToIdle,
    validate: runValidation,
    toStored: serializeFormConfigRecord,
    onSuccess,
    readsNewEntry: true,
  });

  return {
    ...persistence,
    ...editor,
    ...sectionOps,
    ...fieldOps,
    selectedSectionId,
    setSelectedSectionId,
    selectedFieldId,
    setSelectedFieldId,
    validationErrors,
    targetModelRecord,
    modelKey,
    rawRecord,
    updateFormRoot,
    handleValidate,
    resetToIdle,
  };
}
