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
  useRecordOpener,
} from "@/components/cbs-screen";
import { toast } from "@/components/ui/toast";
import { reopenFunction } from "@/lib/cbs-record";
import { logger } from "@/lib/core-logger";
import type { FormDensity, FormLayout, FormSection, ModelConfigRecord } from "@/lib/data-schemas";
import type { CbsOpenFunction } from "@/types";
import { readFormRecords } from "./fc-record-read";
import { type FormConfigValidationError, validateFormConfig } from "./fc-validation";
import { useFcActions } from "./use-fc-actions";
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
  const {
    recordId,
    setRecordId,
    mode,
    setMode,
    recordOrigin,
    setRecordOrigin,
    openFunction,
    setOpenFunction,
    formData,
    setFormData,
    baseline,
    isDirty,
    hydrate,
    reset,
    resolvedInitialId,
    resolvedInitialMode,
  } = useFormConfigPersistence(tabId);

  const queryClient = useQueryClient();
  const [loading, setLoading] = React.useState<boolean>(false);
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
  const initDraft = React.useCallback(
    (cleanId: string) => {
      hydrate(createInitialDraft());
      setRecordId(cleanId);
      setSelectedSectionId(null);
      setSelectedFieldId(null);
    },
    [hydrate, setRecordId],
  );

  const resetToIdle = React.useCallback(() => {
    setSelectedSectionId(null);
    setSelectedFieldId(null);
    setValidationErrors([]);
    setTargetModelRecord(null);
    setRawRecord(undefined);
    reset();
  }, [reset]);

  /** No such layout: back to IDLE, keeping the ID in the search box. */
  const idleWithId = React.useCallback(
    (cleanId: string) => {
      resetToIdle();
      setRecordId(cleanId);
    },
    [resetToIdle, setRecordId],
  );

  /** The model and the layout; a stored layout that can't be read is never replaced by a draft. */
  const readRecord = React.useCallback(
    async (cleanId: string, recordFunction: CbsOpenFunction): Promise<RecordReadResult> => {
      const read = await readFormRecords(queryClient, cleanId, recordFunction);
      if (!read.ok) return { result: "failed", message: read.message };
      const { model, form, isNew, repairs } = read.parsed;
      setTargetModelRecord(model);
      setRawRecord(read.layout);
      setValidationErrors([]);
      if (!form) {
        if (isNew) return { result: "missing" };
        return { result: "failed", message: `Stored layout for #${cleanId} could not be parsed.` };
      }
      hydrate(form);
      setSelectedSectionId(null);
      setSelectedFieldId(null);
      if (repairs.length > 0) {
        logger.warn(`Stored layout #${cleanId} opened with invalid parts dropped`, { repairs });
        toast.add({
          title: "Stored Layout Repaired",
          description: `${repairs.length} invalid part${repairs.length > 1 ? "s were" : " was"} dropped from #${cleanId}. Review the layout and save to store the repaired version.`,
          type: "warning",
        });
      }
      return { result: "found" };
    },
    [hydrate, queryClient],
  );

  const openRecord = useRecordOpener({
    title: "CONFIG.FORM",
    read: readRecord,
    setOrigin: setRecordOrigin,
    setMode,
    setOpenFunction,
    startNew: initDraft,
    onAbsent: idleWithId,
  });

  const fetchRecord = React.useCallback(
    async (id: string, recordFunction: CbsOpenFunction) => {
      const cleanId = (id || "").trim().toUpperCase();
      if (!cleanId) return;
      setRecordId(cleanId);
      setLoading(true);
      try {
        await openRecord(cleanId, recordFunction);
      } finally {
        setLoading(false);
      }
    },
    [openRecord, setRecordId],
  );

  const reloadRecord = React.useCallback(
    async (cleanId: string, recordFunction: CbsOpenFunction) =>
      (await readRecord(cleanId, recordFunction)).result !== "missing",
    [readRecord],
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

  const actions = useFcActions({
    formData,
    recordId,
    recordOrigin,
    setRecordOrigin,
    setMode,
    setOpenFunction,
    validateBeforeSave: runValidation,
    reloadRecord,
    resetToIdle,
  });

  // Opened with a form: read it once (the palette needs the model). A carried-in draft survives the
  // first hydrate (`useCbsPersistence`).
  const hasLoadedInitialRef = React.useRef(false);
  React.useEffect(() => {
    if (hasLoadedInitialRef.current || !resolvedInitialId) return;
    hasLoadedInitialRef.current = true;
    fetchRecord(resolvedInitialId, reopenFunction(openFunction, resolvedInitialMode));
  }, [fetchRecord, resolvedInitialId, resolvedInitialMode, openFunction]);

  return {
    recordId,
    setRecordId,
    mode,
    recordOrigin,
    openFunction,
    formData,
    setFormData,
    baseline,
    isDirty,
    loading,
    selectedSectionId,
    setSelectedSectionId,
    selectedFieldId,
    setSelectedFieldId,
    validationErrors,
    targetModelRecord,
    modelKey,
    rawRecord,
    updateFormRoot,
    ...sectionOps,
    ...fieldOps,
    ...actions,
    fetchRecord,
    handleValidate,
    resetToIdle,
  };
}
