"use client";

import { useQueryClient } from "@tanstack/react-query";
import * as React from "react";
import {
  type RecordReadResult,
  readWithoutRecord,
  toastValidationIssues,
  useRecordEditor,
} from "@/components/cbs-screen";
import { toast } from "@/components/ui/toast";
import { isRecordEditable } from "@/lib/cbs-access";
import { cbs, cbsQueries } from "@/lib/cbs-client";
import {
  parseInquiryConfig,
  readCoreRecord,
  sanitizeInquiryConfigRecord,
} from "@/lib/data-parsers";
import { isReplyDone } from "@/lib/data-schemas";
import type { CbsOpenFunction } from "@/types";
import { type InquiryValidationErrorItem, validateInquiryConfig } from "./ic-validation";
import { useIcActionOps } from "./use-ic-action-ops";
import { useIcColumnOps } from "./use-ic-column-ops";
import { useIcFilterOps } from "./use-ic-filter-ops";
import { INITIAL_INQUIRY_CONFIG, useIcPersistence } from "./use-ic-persistence";

export function useInquiryConfig(tabId?: string) {
  const persistence = useIcPersistence(tabId);
  const { setRecordId, mode, formData, setFormData, hydrate, reset } = persistence;

  const filterOps = useIcFilterOps(setFormData);
  const columnOps = useIcColumnOps(setFormData);
  const actionOps = useIcActionOps(setFormData);

  const queryClient = useQueryClient();
  const [rawRecord, setRawRecord] = React.useState<unknown>(undefined);
  const [validationErrors, setValidationErrors] = React.useState<InquiryValidationErrorItem[]>([]);

  const resetToIdle = React.useCallback(() => {
    reset();
    setValidationErrors([]);
    setRawRecord(undefined);
  }, [reset]);

  /** A new inquiry: the empty definition (the inquiry ID is NOT the target controller). */
  const startNew = React.useCallback(() => {
    hydrate({ ...INITIAL_INQUIRY_CONFIG, INQInfo: { ...INITIAL_INQUIRY_CONFIG.INQInfo } });
    setRawRecord(undefined);
    setValidationErrors([]);
  }, [hydrate]);

  /** One `GET` + the function of the maintenance record (bypasses the runtime schema cache). */
  const read = React.useCallback(
    async (id: string, recordFunction: CbsOpenFunction): Promise<RecordReadResult> => {
      try {
        const res = await cbs.send<unknown>(cbs.inquiryConfig.get(id, { recordFunction }), {
          silent: true,
        });
        if (!isReplyDone(res) || !res.data) return readWithoutRecord(res);
        const parsed = parseInquiryConfig(readCoreRecord(res.data)?.record);
        if (!parsed.success) return { result: "failed", message: parsed.error };
        setRecordId(id);
        setRawRecord(res.data);
        hydrate(parsed.data);
        setValidationErrors([]);
        return { result: "found" };
      } catch {
        return { result: "failed" }; // the transport already notified the user
      }
    },
    [hydrate, setRecordId],
  );

  /** One check for Validate and Save, against the save rules. */
  const checkInquiry = React.useCallback((): boolean => {
    const issues = validateInquiryConfig(formData);
    setValidationErrors(issues);
    if (issues.length > 0) toastValidationIssues(issues.length);
    return issues.length === 0;
  }, [formData]);

  const handleValidate = React.useCallback(() => {
    if (!checkInquiry()) return;
    toast.add({
      title: "Validation Successful",
      description: "All inquiry specifications, criteria, and column definitions verified (✓).",
      type: "success",
    });
  }, [checkInquiry]);

  const onSuccess = React.useCallback(
    () => void queryClient.invalidateQueries({ queryKey: cbsQueries.inquiryConfig.schemaRootKey }),
    [queryClient],
  );

  const editor = useRecordEditor({
    title: "INQUIRY",
    payloads: cbs.inquiryConfig,
    persistence,
    read,
    startNew,
    resetToIdle,
    validate: checkInquiry,
    toStored: sanitizeInquiryConfigRecord,
    onSuccess,
  });

  // Clear validation errors when switching away from edit mode
  React.useEffect(() => {
    if (!isRecordEditable(mode)) setValidationErrors([]);
  }, [mode]);

  return {
    ...persistence,
    ...editor,
    rawRecord,
    validationErrors,
    resetToIdle,
    handleValidate,
    filterOps,
    columnOps,
    actionOps,
  };
}
