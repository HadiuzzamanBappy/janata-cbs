"use client";

import * as React from "react";
import { useRecordLifecycle } from "@/components/cbs-screen";
import { toast } from "@/components/ui/toast";
import { cbs } from "@/lib/cbs-client";
import { broadcastRecordMutation } from "@/lib/cbs-screen";
import type { FormConfigRecord } from "@/lib/data-schemas";
import type { CbsOpenFunction, CbsRecordOrigin, CbsScreenMode } from "@/types";

export interface UseFormMutationsProps {
  modelCode: string;
  schema: FormConfigRecord | null;
  searchRecordId: string;
  values: Record<string, unknown>;
  recordOrigin: CbsRecordOrigin | null;
  setRecordOrigin: (origin: CbsRecordOrigin | null) => void;
  setScreenMode: (mode: CbsScreenMode) => void;
  setOpenFunction: (openFunction: CbsOpenFunction | null) => void;
  validate: () => boolean;
  clearForm: () => void;
  /** The form's read of the record (`GET` + the function); false when the core no longer has it. */
  reloadRecord: (recordId: string, openFunction: CbsOpenFunction) => Promise<boolean>;
}

/**
 * The form's record actions (Commit, Hold, Delete, Authorize, Reverse) on `useRecordLifecycle`:
 * each sends the whole record or its ID, then re-reads it. Other windows are told on success.
 */
export function useFormMutations({
  modelCode,
  schema,
  searchRecordId,
  values,
  recordOrigin,
  setRecordOrigin,
  setScreenMode,
  setOpenFunction,
  validate,
  clearForm,
  reloadRecord,
}: UseFormMutationsProps) {
  const payloads = React.useMemo(() => cbs.model(modelCode), [modelCode]);
  const onSuccess = React.useCallback(
    (recordId: string) => broadcastRecordMutation(modelCode, recordId),
    [modelCode],
  );
  const lifecycle = useRecordLifecycle<Record<string, unknown>>({
    payloads,
    title: schema?.title ?? modelCode,
    origin: recordOrigin,
    setOrigin: setRecordOrigin,
    setMode: setScreenMode,
    setOpenFunction,
    reload: reloadRecord,
    onGone: clearForm,
    onSuccess,
  });

  /** The open record's ID, or a warning and null when there is none. */
  const targetId = React.useCallback((): string | null => {
    const id = (searchRecordId || "").trim();
    if (id) return id;
    toast.add({
      title: "Record ID Required",
      description: "Enter or select a Record ID first.",
      type: "warning",
    });
    return null;
  }, [searchRecordId]);

  const { commit, hold, remove, authorize, reverse } = lifecycle;
  const handlers = React.useMemo(() => {
    const withId = (action: (id: string) => Promise<boolean>) => async () => {
      const id = targetId();
      if (id) await action(id);
    };
    return {
      handleSubmit: async (e?: React.SyntheticEvent) => {
        e?.preventDefault();
        if (!validate()) return;
        const id = targetId();
        if (id) await commit(id, values);
      },
      handleHold: withId((id) => hold(id, values)),
      handleDelete: withId(remove),
      handleAuthorize: withId(authorize),
      handleReverse: withId(reverse),
    };
  }, [targetId, validate, values, commit, hold, remove, authorize, reverse]);

  return { submitting: lifecycle.submitting, ...handlers };
}
