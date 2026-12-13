"use client";

import * as React from "react";
import {
  type RecordReadResult,
  toastValidationIssues,
  useRecordOpener,
} from "@/components/cbs-screen";
import { toast } from "@/components/ui/toast";
import { isRecordEditable } from "@/lib/cbs-access";
import { cbs } from "@/lib/cbs-client";
import { reopenFunction } from "@/lib/cbs-record";
import { parseInquiryConfig } from "@/lib/data-parsers";
import { isApiNotFound, isApiSuccess } from "@/lib/data-schemas";
import { CBS_EDIT_MODE, CBS_RECORD_ORIGIN, type CbsOpenFunction, CbsRecordFunction } from "@/types";
import { type InquiryValidationErrorItem, validateInquiryConfig } from "./ic-validation";
import { useIcActionOps } from "./use-ic-action-ops";
import { useIcActions } from "./use-ic-actions";
import { useIcColumnOps } from "./use-ic-column-ops";
import { useIcFilterOps } from "./use-ic-filter-ops";
import { INITIAL_INQUIRY_CONFIG, useIcPersistence } from "./use-ic-persistence";

export function useInquiryConfig(tabId?: string) {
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
    hydrate,
    reset,
    isDirty,
    dirtyKeys,
    resolvedInitialId,
    resolvedInitialMode,
  } = useIcPersistence(tabId);

  const filterOps = useIcFilterOps(setFormData);
  const columnOps = useIcColumnOps(setFormData);
  const actionOps = useIcActionOps(setFormData);

  const [loading, setLoading] = React.useState<boolean>(false);
  const [rawRecord, setRawRecord] = React.useState<unknown>(undefined);
  const [validationErrors, setValidationErrors] = React.useState<InquiryValidationErrorItem[]>([]);

  // 1. Reset screen to idle state
  const resetToIdle = React.useCallback(() => {
    reset();
    setValidationErrors([]);
    setRawRecord(undefined);
  }, [reset]);

  // 2. A new inquiry draft (the inquiry ID is NOT the target controller)
  const initDraft = React.useCallback(
    (cleanId: string) => {
      hydrate({ ...INITIAL_INQUIRY_CONFIG, INQInfo: { ...INITIAL_INQUIRY_CONFIG.INQInfo } });
      setRawRecord(undefined);
      setRecordId(cleanId);
      setValidationErrors([]);
    },
    [hydrate, setRecordId],
  );

  /** No such inquiry: back to IDLE, keeping the ID in the search box. */
  const idleWithId = React.useCallback(
    (cleanId: string) => {
      resetToIdle();
      setRecordId(cleanId);
    },
    [resetToIdle, setRecordId],
  );

  // 3. One `GET` + the function of the maintenance record (bypasses the runtime schema cache)
  const readRecord = React.useCallback(
    async (cleanId: string, recordFunction: CbsOpenFunction): Promise<RecordReadResult> => {
      try {
        const res = await cbs.send<unknown>(cbs.inquiryConfig.get(cleanId, { recordFunction }), {
          silent: true,
        });
        if (isApiSuccess(res) && res.data) {
          const parsed = parseInquiryConfig(res.data);
          if (!parsed.success) return { result: "failed", message: parsed.error };
          setRawRecord(res.data);
          hydrate(parsed.data);
          setRecordId(cleanId);
          setValidationErrors([]);
          return { result: "found" };
        }
        const missing = isApiSuccess(res) || isApiNotFound(res);
        return { result: missing ? "missing" : "failed", message: res.message };
      } catch {
        return { result: "failed" }; // the transport already notified the user
      }
    },
    [hydrate, setRecordId],
  );

  const openRecord = useRecordOpener({
    title: "INQUIRY",
    read: readRecord,
    setOrigin: setRecordOrigin,
    setMode,
    setOpenFunction,
    startNew: initDraft,
    onAbsent: idleWithId,
  });

  const loadRecord = React.useCallback(
    async (idToLoad: string, recordFunction: CbsOpenFunction) => {
      const cleanId = (idToLoad || "").trim().toUpperCase();
      if (!cleanId) return;
      setLoading(true);
      try {
        await openRecord(cleanId, recordFunction);
      } finally {
        setLoading(false);
      }
    },
    [openRecord],
  );

  const reloadRecord = React.useCallback(
    async (cleanId: string, recordFunction: CbsOpenFunction) =>
      (await readRecord(cleanId, recordFunction)).result !== "missing",
    [readRecord],
  );

  /** A new inquiry with the ID the core gave (`GET` + `ID`): the empty draft, origin `new`, EDIT. */
  const handleCreateNew = React.useCallback(
    (newId?: string) => {
      const cleanId = (newId || "").trim().toUpperCase();
      if (!cleanId) return;
      initDraft(cleanId);
      setRecordOrigin(CBS_RECORD_ORIGIN.NEW);
      setOpenFunction(CbsRecordFunction.INSERT);
      setMode(CBS_EDIT_MODE);
      toast.add({
        title: "New Inquiry Draft",
        description: `New inquiry #${cleanId}. Configure it and commit to create.`,
        type: "info",
      });
    },
    [initDraft, setRecordOrigin, setOpenFunction, setMode],
  );

  // 4. Opened with an inquiry: read it once. A new inquiry with unsaved edits keeps its draft.
  const hasLoadedInitialRef = React.useRef(false);
  React.useEffect(() => {
    if (hasLoadedInitialRef.current || !resolvedInitialId) return;
    hasLoadedInitialRef.current = true;
    if (recordOrigin === CBS_RECORD_ORIGIN.NEW && isDirty) return;
    loadRecord(resolvedInitialId, reopenFunction(openFunction, resolvedInitialMode));
  }, [resolvedInitialId, resolvedInitialMode, openFunction, loadRecord, recordOrigin, isDirty]);

  // 5. Validate against the save rules
  const handleValidate = React.useCallback((): boolean => {
    const issues = validateInquiryConfig(formData);
    if (issues.length > 0) {
      setValidationErrors(issues);
      toastValidationIssues(issues.length);
      return false;
    }
    setValidationErrors([]);
    toast.add({
      title: "Validation Successful",
      description: "All inquiry specifications, criteria, and column definitions verified (✓).",
      type: "success",
    });
    return true;
  }, [formData]);

  // Clear validation errors when switching away from edit mode
  React.useEffect(() => {
    if (!isRecordEditable(mode)) {
      setValidationErrors([]);
    }
  }, [mode]);

  // 6. Action operations via specialized hook
  const actions = useIcActions({
    formData,
    recordId,
    recordOrigin,
    setRecordOrigin,
    setMode,
    setOpenFunction,
    handleValidate,
    reloadRecord,
    resetToIdle,
  });

  return {
    recordId,
    setRecordId,
    mode,
    recordOrigin,
    openFunction,
    formData,
    setFormData,
    baseline,
    loading,
    rawRecord,
    isDirty,
    dirtyKeys,
    validationErrors,
    resetToIdle,
    handleCreateNew,
    loadRecord,
    handleValidate,
    ...actions,
    filterOps,
    columnOps,
    actionOps,
  };
}
