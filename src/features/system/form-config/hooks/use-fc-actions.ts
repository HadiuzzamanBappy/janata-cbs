/**
 * @fileoverview Record actions for CONFIG.FORM on `useRecordLifecycle`: Commit sends the whole
 * serialized layout, each action re-reads it, and every cached operational form is rebuilt.
 *
 * @module features/system/form-config/hooks/use-fc-actions
 */

"use client";

import { useQueryClient } from "@tanstack/react-query";
import * as React from "react";
import { useRecordLifecycle } from "@/components/cbs-screen";
import { cbs, cbsQueries } from "@/lib/cbs-client";
import { broadcastRecordMutation } from "@/lib/cbs-screen";
import { serializeFormConfigRecord } from "@/lib/data-parsers";
import type { FormConfigRecord } from "@/lib/data-schemas";
import {
  CbsControlTable,
  type CbsOpenFunction,
  type CbsRecordOrigin,
  type CbsScreenMode,
} from "@/types";

export interface UseFcActionsParams {
  formData: FormConfigRecord;
  recordId: string;
  recordOrigin: CbsRecordOrigin | null;
  setRecordOrigin: (origin: CbsRecordOrigin | null) => void;
  setMode: (mode: CbsScreenMode) => void;
  setOpenFunction: (openFunction: CbsOpenFunction | null) => void;
  /** Shows validation issues; returns true when the draft may be saved. */
  validateBeforeSave: () => boolean;
  /** The screen's read of the form (`GET` + the function); false when the core no longer has the layout. */
  reloadRecord: (id: string, openFunction: CbsOpenFunction) => Promise<boolean>;
  resetToIdle: () => void;
}

export function useFcActions({
  formData,
  recordId,
  recordOrigin,
  setRecordOrigin,
  setMode,
  setOpenFunction,
  validateBeforeSave,
  reloadRecord,
  resetToIdle,
}: UseFcActionsParams) {
  const queryClient = useQueryClient();
  const onSuccess = React.useCallback(
    (id: string) => {
      broadcastRecordMutation(CbsControlTable.FORM_CONFIG, id.trim().toUpperCase());
      void queryClient.invalidateQueries({ queryKey: cbsQueries.formConfig.schemaRootKey });
    },
    [queryClient],
  );

  const { submitting, commit, hold, authorize, remove, reverse } = useRecordLifecycle({
    payloads: cbs.formConfig,
    title: "CONFIG.FORM",
    origin: recordOrigin,
    setOrigin: setRecordOrigin,
    setMode,
    setOpenFunction,
    reload: reloadRecord,
    onGone: resetToIdle,
    onSuccess,
  });

  return React.useMemo(() => {
    const id = recordId.trim().toUpperCase();
    const withId = (action: (target: string) => Promise<boolean>) => async () => {
      if (id) await action(id);
    };
    return {
      submitting,
      handleSubmit: async () => {
        if (id && validateBeforeSave()) await commit(id, serializeFormConfigRecord(formData));
      },
      // Hold parks the work in progress: the draft is sent unvalidated
      handleHold: withId((target) => hold(target, serializeFormConfigRecord(formData))),
      handleAuthorize: withId(authorize),
      handleDelete: withId(remove),
      handleReverse: withId(reverse),
    };
  }, [
    recordId,
    submitting,
    validateBeforeSave,
    commit,
    formData,
    hold,
    authorize,
    remove,
    reverse,
  ]);
}
