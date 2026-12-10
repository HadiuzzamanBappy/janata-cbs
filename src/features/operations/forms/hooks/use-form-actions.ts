"use client";

import * as React from "react";
import { type RecordReadResult, useRecordOpener } from "@/components/cbs-screen";
import { toast } from "@/components/ui/toast";
import { cbs } from "@/lib/cbs-client";
import { normalizeRecordDates } from "@/lib/cbs-form-spec";
import { useRecordMutationSubscriber } from "@/lib/cbs-screen";
import { type FormConfigRecord, isApiNotFound, isApiSuccess } from "@/lib/data-schemas";
import {
  CBS_EDIT_MODE,
  CBS_IDLE_MODE,
  CBS_RECORD_ORIGIN,
  CBS_VIEW_MODE,
  type CbsRecordOrigin,
  type CbsScreenMode,
} from "@/types";

export interface UseFormActionsProps {
  modelCode: string;
  schema: FormConfigRecord | null;
  searchRecordId: string;
  setSearchRecordId: (id: string) => void;
  screenMode: CbsScreenMode;
  setScreenMode: (mode: CbsScreenMode) => void;
  recordOrigin: CbsRecordOrigin | null;
  setRecordOrigin: (origin: CbsRecordOrigin | null) => void;
  isDirty: boolean;
  hydrate: (record: Record<string, unknown>) => void;
  clearForm: () => void;
  validate: () => boolean;
}

/**
 * Opens records (Load, Edit, a typed command, a reopened tab or popup), new IDs, the local
 * VIEW → EDIT switch and Validate. Every open is one `GET` + `S` (`useRecordOpener`).
 */
export function useFormActions({
  modelCode,
  schema,
  searchRecordId,
  setSearchRecordId,
  screenMode,
  setScreenMode,
  recordOrigin,
  setRecordOrigin,
  isDirty,
  hydrate,
  clearForm,
  validate,
}: UseFormActionsProps) {
  // The record last read (or started new), so the mount-time effect never reads it twice
  const lastLoadedKeyRef = React.useRef<string | null>(null);
  const keyOf = React.useCallback((id: string) => `${modelCode}:${id}`, [modelCode]);

  /** One `GET` + `S`: a found record is hydrated (dates to ISO once, here). */
  const readRecord = React.useCallback(
    async (recordId: string): Promise<RecordReadResult> => {
      if (!schema || !modelCode) return { result: "failed" };
      lastLoadedKeyRef.current = keyOf(recordId);
      try {
        const res = await cbs.send<Record<string, unknown>>(cbs.model(modelCode).get(recordId), {
          silent: true,
        });
        if (isApiSuccess(res) && res.data) {
          hydrate(normalizeRecordDates(schema, res.data));
          if (recordId !== searchRecordId) setSearchRecordId(recordId);
          return { result: "found" };
        }
        const missing = isApiSuccess(res) || isApiNotFound(res);
        return { result: missing ? "missing" : "failed", message: res.message };
      } catch {
        // cbs.send already reported it (session expiry) or it was aborted
        return { result: "failed" };
      }
    },
    [schema, modelCode, keyOf, hydrate, searchRecordId, setSearchRecordId],
  );

  /** An empty form keeping the ID: the start of a new record, or IDLE after a miss. */
  const emptyWithId = React.useCallback(
    (recordId: string) => {
      clearForm();
      setSearchRecordId(recordId);
      lastLoadedKeyRef.current = keyOf(recordId);
    },
    [clearForm, setSearchRecordId, keyOf],
  );

  const openRecord = useRecordOpener({
    title: schema?.title ?? modelCode,
    read: readRecord,
    setOrigin: setRecordOrigin,
    setMode: setScreenMode,
    startNew: emptyWithId,
    onAbsent: emptyWithId,
  });

  /** The screen's re-read after an action: false only when the core no longer has the record. */
  const reloadRecord = React.useCallback(
    async (recordId: string) => (await readRecord(recordId)).result !== "missing",
    [readRecord],
  );

  // Opened with a record (a typed command, a reopened tab or popup): read it once. A new entry
  // with unsaved edits carried in by a remount or dock keeps its draft: the core has nothing yet.
  React.useEffect(() => {
    const cleanId = searchRecordId?.trim();
    if (!schema || !cleanId || screenMode === CBS_IDLE_MODE) return;
    const loadKey = keyOf(cleanId);
    if (lastLoadedKeyRef.current === loadKey) return;
    lastLoadedKeyRef.current = loadKey;
    if (recordOrigin === CBS_RECORD_ORIGIN.NEW && isDirty) return;
    void openRecord(cleanId, screenMode);
  }, [schema, searchRecordId, screenMode, keyOf, recordOrigin, isDirty, openRecord]);

  // Another window changed this record: show what the core now holds
  useRecordMutationSubscriber((mutation) => {
    if (searchRecordId && mutation.recordId === searchRecordId.trim().toUpperCase()) {
      void readRecord(searchRecordId.trim());
    }
  }, modelCode);

  const resolveTargetId = React.useCallback(
    (targetId?: unknown, actionName = "edit"): string | null => {
      const raw = typeof targetId === "string" ? targetId : searchRecordId;
      const id = (typeof raw === "string" ? raw : String(raw || "")).trim();
      if (!id) {
        toast.add({
          title: "Input Required",
          description: `Please enter or select a Record ID to ${actionName}.`,
          type: "warning",
        });
        return null;
      }
      return id;
    },
    [searchRecordId],
  );

  /** A new record with the ID the core gave (`GET` + `ID`): empty values, origin `new`, EDIT. */
  const handleCreateNew = React.useCallback(
    (allocatedId?: string) => {
      const targetId = (allocatedId || "").trim();
      if (!schema || !targetId) return;
      emptyWithId(targetId);
      setRecordOrigin(CBS_RECORD_ORIGIN.NEW);
      setScreenMode(CBS_EDIT_MODE);
      toast.add({
        title: "New Record Entry",
        description: `New record #${targetId} for ${schema.title}`,
        type: "info",
      });
    },
    [schema, emptyWithId, setRecordOrigin, setScreenMode],
  );

  const handleAmend = React.useCallback(
    (targetId?: unknown) => {
      const id = resolveTargetId(targetId, "edit");
      if (id) void openRecord(id, CBS_EDIT_MODE);
    },
    [resolveTargetId, openRecord],
  );

  const handleView = React.useCallback(
    (targetId?: unknown) => {
      const id = resolveTargetId(targetId, "view");
      if (id) void openRecord(id, CBS_VIEW_MODE);
    },
    [resolveTargetId, openRecord],
  );

  /** VIEW → EDIT on the record already shown; nothing is sent. */
  const handleEdit = React.useCallback(() => setScreenMode(CBS_EDIT_MODE), [setScreenMode]);

  const handleValidate = React.useMemo(() => {
    if (screenMode === CBS_IDLE_MODE || !schema) return undefined;
    return () => {
      if (!validate()) return;
      toast.add({
        title: "Validation Check Passed",
        description: `All rules validated for ${schema.title}`,
        type: "success",
      });
    };
  }, [screenMode, schema, validate]);

  return {
    reloadRecord,
    handleCreateNew,
    handleAmend,
    handleView,
    handleEdit,
    handleValidate,
  };
}
