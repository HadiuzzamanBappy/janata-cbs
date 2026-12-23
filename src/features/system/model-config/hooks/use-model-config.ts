/**
 * @fileoverview Main state and lifecycle hook for the MODEL.CONFIG feature.
 * Coordinates persistence, property tree mutations, validation, and domain actions.
 *
 * @module features/system/model-config/hooks/use-model-config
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
import { isRecordEditable } from "@/lib/cbs-access";
import { cbsQueries, ModelConfigNotFoundError } from "@/lib/cbs-client";
import { reopenFunction } from "@/lib/cbs-record";
import type { ModelConfigRecord } from "@/lib/data-schemas";
import { CBS_EDIT_MODE, CBS_RECORD_ORIGIN, type CbsOpenFunction, CbsRecordFunction } from "@/types";
import { type ModelValidationErrorItem, validateModelConfig } from "./mc-validation";
import { useMcActions } from "./use-mc-actions";
import { INITIAL_MODEL, useModelConfigPersistence } from "./use-mc-persistence";
import { useMcPropertyOps } from "./use-mc-property-ops";

export function useModelConfig(tabId?: string) {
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
    hydrate,
    reset,
    baseline,
    isDirty,
    resolvedInitialId,
    resolvedInitialMode,
  } = useModelConfigPersistence(tabId);

  const queryClient = useQueryClient();
  const [loading, setLoading] = React.useState<boolean>(false);
  // The record as loaded: the saved copy the committed-column rules compare against
  const [rawRecord, setRawRecord] = React.useState<ModelConfigRecord | undefined>(undefined);
  const [validationErrors, setValidationErrors] = React.useState<ModelValidationErrorItem[]>([]);

  const { addField, addSubField, updateField, removeField, committedProperty } = useMcPropertyOps(
    formData.PROPERTIES || [],
    setFormData,
    rawRecord?.PROPERTIES,
  );

  const resetToIdle = React.useCallback(() => {
    reset();
    setRawRecord(undefined);
    setValidationErrors([]);
  }, [reset]);

  /** A new model: the empty draft, its table named after the ID. */
  const initDraft = React.useCallback(
    (cleanId: string) => {
      setRawRecord(undefined);
      setRecordId(cleanId);
      hydrate({ ...INITIAL_MODEL, TABLENAME: cleanId.replace(/[.-]/g, "_") });
      setValidationErrors([]);
    },
    [hydrate, setRecordId],
  );

  /** No such model: back to IDLE, keeping the ID in the search box. */
  const idleWithId = React.useCallback(
    (cleanId: string) => {
      resetToIdle();
      setRecordId(cleanId);
    },
    [resetToIdle, setRecordId],
  );

  /**
   * One fresh `GET` + the function (another user may have saved or authorized the model). Only a model the
   * core says doesn't exist is missing: any other failure keeps the screen as it is, since a blank
   * draft saved over an existing model would drop its columns.
   */
  const readRecord = React.useCallback(
    async (cleanId: string, recordFunction: CbsOpenFunction): Promise<RecordReadResult> => {
      try {
        // `enabled` is observer-only, and `cleanId` is already known to be non-empty
        const { enabled: _enabled, ...recordQuery } = cbsQueries.modelConfig.record(
          cleanId,
          recordFunction,
        );
        const record = await queryClient.query({ ...recordQuery, staleTime: 0 });
        if (!record?.TABLENAME) return { result: "missing" };
        setRawRecord(record);
        hydrate(record);
        return { result: "found" };
      } catch (err) {
        const message = err instanceof Error ? err.message : `Failed to load #${cleanId}`;
        return err instanceof ModelConfigNotFoundError
          ? { result: "missing", newId: err.newId, message }
          : { result: "failed", message };
      }
    },
    [hydrate, queryClient],
  );

  const openRecord = useRecordOpener({
    title: "MODEL.CONFIG",
    read: readRecord,
    setOrigin: setRecordOrigin,
    setMode,
    setOpenFunction,
    startNew: initDraft,
    onAbsent: idleWithId,
  });

  const fetchRecord = React.useCallback(
    async (targetId: string, recordFunction: CbsOpenFunction) => {
      const cleanId = targetId.trim().toUpperCase();
      if (!cleanId) return;
      setLoading(true);
      setRecordId(cleanId);
      setValidationErrors([]);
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

  // One check for Validate and Save: the errors go to the checklist, a warning says how many
  const checkModel = React.useCallback((): boolean => {
    const errors = validateModelConfig(formData, rawRecord);
    setValidationErrors(errors);
    if (errors.length > 0) toastValidationIssues(errors.length);
    return errors.length === 0;
  }, [formData, rawRecord]);

  const handleValidate = React.useCallback((): boolean => {
    if (!checkModel()) return false;
    toast.add({
      title: "Validation Successful",
      description: "All dictionary constraints and required properties verified (✓).",
      type: "success",
    });
    return true;
  }, [checkModel]);

  const { submitting, handleSubmit, handleAuthorize, handleHold, handleDelete, handleReverse } =
    useMcActions({
      formData,
      checkModel,
      recordId,
      recordOrigin,
      setRecordOrigin,
      setMode,
      setOpenFunction,
      reloadRecord,
      resetToIdle,
    });

  /** A new model with the ID the core gave (`GET` + `ID`): the empty draft, origin `new`, EDIT. */
  const handleCreateNew = React.useCallback(
    (newId?: string) => {
      const cleanId = (newId || "").trim().toUpperCase();
      if (!cleanId) return;
      initDraft(cleanId);
      setRecordOrigin(CBS_RECORD_ORIGIN.NEW);
      setOpenFunction(CbsRecordFunction.INPUT);
      setMode(CBS_EDIT_MODE);
      toast.add({
        title: "New Model Draft",
        description: `New draft schema #${cleanId}. Complete properties and Save.`,
        type: "info",
      });
    },
    [initDraft, setRecordOrigin, setOpenFunction, setMode],
  );

  React.useEffect(() => {
    if (!isRecordEditable(mode)) setValidationErrors([]);
  }, [mode]);

  // Opened with a model: read it once. A new model with unsaved edits keeps its draft.
  const hasLoadedInitialRef = React.useRef(false);
  React.useEffect(() => {
    if (hasLoadedInitialRef.current || !resolvedInitialId) return;
    hasLoadedInitialRef.current = true;
    if (recordOrigin === CBS_RECORD_ORIGIN.NEW && isDirty) return;
    fetchRecord(resolvedInitialId, reopenFunction(openFunction, resolvedInitialMode));
  }, [fetchRecord, resolvedInitialId, resolvedInitialMode, openFunction, recordOrigin, isDirty]);

  return {
    recordId,
    setRecordId,
    mode,
    recordOrigin,
    openFunction,
    formData,
    setFormData,
    baseline,
    rawRecord,
    isDirty,
    loading,
    submitting,
    fetchRecord,
    handleValidate,
    handleSubmit,
    handleAuthorize,
    handleHold,
    handleDelete,
    handleReverse,
    validationErrors,
    addField,
    addSubField,
    updateField,
    removeField,
    committedProperty,
    handleCreateNew,
    resetToIdle,
  };
}
