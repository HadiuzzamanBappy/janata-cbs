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

/**
 * Commit (the whole sanitized tree), Hold, Authorize, Delete and Reverse on `useRecordLifecycle`;
 * the sidebar refetches after each.
 */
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

  const { submitting, commit, hold, authorize, remove, reverse } = useRecordLifecycle({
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
    const withId = (action: (target: string) => Promise<boolean>) => async () => {
      if (id) await action(id);
    };
    return {
      submitting,
      handleSubmit: async () => {
        if (id && handleValidate()) await commit(id, sanitizeMenuTreeRecord(formData));
      },
      // Hold parks the work in progress: the draft is sent unvalidated
      handleHold: withId((target) => hold(target, sanitizeMenuTreeRecord(formData))),
      handleAuthorize: withId(authorize),
      handleDelete: withId(remove),
      handleReverse: withId(reverse),
    };
  }, [recordId, submitting, handleValidate, commit, formData, hold, authorize, remove, reverse]);
}
