"use client";

import { useQueryClient } from "@tanstack/react-query";
import * as React from "react";
import { useRecordLifecycle } from "@/components/cbs-screen";
import { cbs, cbsQueries } from "@/lib/cbs-client";
import { sanitizeMenuTreeRecord } from "@/lib/data-parsers";
import type { MenuTreeRecord } from "@/lib/data-schemas";
import type { CbsOpenFunction, CbsRecordOrigin, CbsScreenMode } from "@/types";

export interface UseMdActionsOptions {
  formData: MenuTreeRecord;
  recordId: string;
  recordOrigin: CbsRecordOrigin | null;
  setRecordOrigin: (origin: CbsRecordOrigin | null) => void;
  setMode: (mode: CbsScreenMode) => void;
  setOpenFunction: (openFunction: CbsOpenFunction | null) => void;
  handleValidate: () => boolean;
  /** The screen's read of the tree (`GET` + the function); false when the core no longer has it. */
  reloadTree: (id: string, openFunction: CbsOpenFunction) => Promise<boolean>;
  resetToIdle: () => void;
}

/** Commit (the whole sanitized tree) and Authorize on `useRecordLifecycle`; the sidebar refetches. */
export function useMdActions({
  formData,
  recordId,
  recordOrigin,
  setRecordOrigin,
  setMode,
  setOpenFunction,
  handleValidate,
  reloadTree,
  resetToIdle,
}: UseMdActionsOptions) {
  const queryClient = useQueryClient();
  const onSuccess = React.useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: cbsQueries.menuTree.active().queryKey });
  }, [queryClient]);

  const { submitting, commit, authorize } = useRecordLifecycle({
    payloads: cbs.menuTree,
    title: "MENU.TREE",
    origin: recordOrigin,
    setOrigin: setRecordOrigin,
    setMode,
    setOpenFunction,
    reload: reloadTree,
    onGone: resetToIdle,
    onSuccess,
  });

  return React.useMemo(() => {
    const id = recordId.trim().toUpperCase();
    return {
      submitting,
      handleSubmit: async () => {
        if (id && handleValidate()) await commit(id, sanitizeMenuTreeRecord(formData));
      },
      handleAuthorize: async () => {
        if (id) await authorize(id);
      },
    };
  }, [recordId, submitting, handleValidate, commit, formData, authorize]);
}
