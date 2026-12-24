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
  useRecordEditor,
} from "@/components/cbs-screen";
import { toast } from "@/components/ui/toast";
import { isRecordEditable } from "@/lib/cbs-access";
import { cbs, cbsQueries, ModelConfigNotFoundError } from "@/lib/cbs-client";
import { sanitizeModelConfigRecord } from "@/lib/data-parsers";
import type { ModelConfigRecord } from "@/lib/data-schemas";
import type { CbsOpenFunction } from "@/types";
import { type ModelValidationErrorItem, validateModelConfig } from "./mc-validation";
import { INITIAL_MODEL, useModelConfigPersistence } from "./use-mc-persistence";
import { useMcPropertyOps } from "./use-mc-property-ops";

export function useModelConfig(tabId?: string) {
  const persistence = useModelConfigPersistence(tabId);
  const { setRecordId, mode, formData, setFormData, hydrate, reset } = persistence;

  const queryClient = useQueryClient();
  // The record as loaded: the saved copy the committed-column rules compare against
  const [rawRecord, setRawRecord] = React.useState<ModelConfigRecord | undefined>(undefined);
  const [validationErrors, setValidationErrors] = React.useState<ModelValidationErrorItem[]>([]);

  const propertyOps = useMcPropertyOps(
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
  const startNew = React.useCallback(
    (id: string) => {
      setRawRecord(undefined);
      hydrate({ ...INITIAL_MODEL, TABLENAME: id.replace(/[.-]/g, "_") });
      setValidationErrors([]);
    },
    [hydrate],
  );

  /**
   * One fresh `GET` + the function (another user may have saved or authorized the model). Only a model the
   * core says doesn't exist is missing: any other failure keeps the screen as it is, since a blank
   * draft saved over an existing model would drop its columns.
   */
  const read = React.useCallback(
    async (id: string, recordFunction: CbsOpenFunction): Promise<RecordReadResult> => {
      try {
        // `enabled` is observer-only, and `id` is already known to be non-empty
        const { enabled: _enabled, ...recordQuery } = cbsQueries.modelConfig.record(
          id,
          recordFunction,
        );
        const record = await queryClient.query({ ...recordQuery, staleTime: 0 });
        if (!record?.TABLENAME) return { result: "missing" };
        setRecordId(id);
        setRawRecord(record);
        hydrate(record);
        setValidationErrors([]);
        return { result: "found" };
      } catch (err) {
        const message = err instanceof Error ? err.message : `Failed to load #${id}`;
        return err instanceof ModelConfigNotFoundError
          ? { result: "missing", newId: err.newId, message }
          : { result: "failed", message };
      }
    },
    [hydrate, setRecordId, queryClient],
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

  // The model and every cached form built on it are refetched
  const onSuccess = React.useCallback(
    (id: string) => {
      const modelId = id.trim().toUpperCase();
      void queryClient.invalidateQueries({ queryKey: cbsQueries.modelConfig.recordKey(modelId) });
      void queryClient.invalidateQueries({ queryKey: cbsQueries.formConfig.schemaRootKey });
    },
    [queryClient],
  );

  const editor = useRecordEditor({
    title: "MODEL.CONFIG",
    payloads: cbs.modelConfig,
    persistence,
    read,
    startNew,
    resetToIdle,
    validate: checkModel,
    toStored: sanitizeModelConfigRecord,
    onSuccess,
  });

  React.useEffect(() => {
    if (!isRecordEditable(mode)) setValidationErrors([]);
  }, [mode]);

  return {
    ...persistence,
    ...editor,
    ...propertyOps,
    rawRecord,
    validationErrors,
    handleValidate,
    resetToIdle,
  };
}
