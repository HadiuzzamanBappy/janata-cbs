/**
 * @fileoverview Record actions for MODEL.CONFIG on `useRecordLifecycle`: Commit sends the whole
 * (sanitized) model, each action re-reads it, and every form built on the model is refetched.
 *
 * @module features/system/model-config/hooks/use-mc-actions
 */

"use client";

import { useQueryClient } from "@tanstack/react-query";
import * as React from "react";
import { useRecordLifecycle } from "@/components/cbs-screen";
import { cbs, cbsQueries } from "@/lib/cbs-client";
import { broadcastRecordMutation } from "@/lib/cbs-screen";
import { sanitizeModelConfigRecord } from "@/lib/data-parsers";
import type { ModelConfigRecord } from "@/lib/data-schemas";
import {
  CbsControlTable,
  type CbsOpenFunction,
  type CbsRecordOrigin,
  type CbsScreenMode,
} from "@/types";

export interface UseMcActionsParams {
  formData: ModelConfigRecord;
  /** The screen's validation (`useModelConfig`): shows any issues and returns whether it passed. */
  checkModel: () => boolean;
  recordId: string;
  recordOrigin: CbsRecordOrigin | null;
  setRecordOrigin: (origin: CbsRecordOrigin | null) => void;
  setMode: (mode: CbsScreenMode) => void;
  setOpenFunction: (openFunction: CbsOpenFunction | null) => void;
  /** The screen's read of the model (`GET` + the function); false when the core no longer has it. */
  reloadRecord: (id: string, openFunction: CbsOpenFunction) => Promise<boolean>;
  resetToIdle: () => void;
}

export function useMcActions({
  formData,
  checkModel,
  recordId,
  recordOrigin,
  setRecordOrigin,
  setMode,
  setOpenFunction,
  reloadRecord,
  resetToIdle,
}: UseMcActionsParams) {
  const queryClient = useQueryClient();

  // Other windows reread the model, and every cached form built on it is rebuilt
  const onSuccess = React.useCallback(
    (id: string) => {
      const syncId = id.trim().toUpperCase();
      broadcastRecordMutation(CbsControlTable.MODEL_DEFINITION, syncId);
      void queryClient.invalidateQueries({ queryKey: cbsQueries.modelConfig.recordKey(syncId) });
      void queryClient.invalidateQueries({ queryKey: cbsQueries.formConfig.schemaRootKey });
    },
    [queryClient],
  );

  const { submitting, commit, hold, authorize, remove, reverse } = useRecordLifecycle({
    payloads: cbs.modelConfig,
    title: "MODEL.CONFIG",
    origin: recordOrigin,
    setOrigin: setRecordOrigin,
    setMode,
    setOpenFunction,
    reload: reloadRecord,
    onGone: resetToIdle,
    onSuccess,
  });

  return React.useMemo(() => {
    const id = recordId.trim();
    const withId = (action: (target: string) => Promise<boolean>) => async () => {
      if (id) await action(id);
    };
    return {
      submitting,
      handleSubmit: async () => {
        if (id && checkModel()) await commit(id, sanitizeModelConfigRecord(formData));
      },
      // Hold parks the work in progress: the draft is sent unvalidated
      handleHold: withId((target) => hold(target, sanitizeModelConfigRecord(formData))),
      handleAuthorize: withId(authorize),
      handleDelete: withId(remove),
      handleReverse: withId(reverse),
    };
  }, [recordId, submitting, checkModel, formData, commit, hold, authorize, remove, reverse]);
}
