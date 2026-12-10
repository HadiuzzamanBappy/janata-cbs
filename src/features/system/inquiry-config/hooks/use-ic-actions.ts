"use client";

import { useQueryClient } from "@tanstack/react-query";
import * as React from "react";
import { useRecordLifecycle } from "@/components/cbs-screen";
import { toast } from "@/components/ui/toast";
import { cbs, cbsQueries } from "@/lib/cbs-client";
import { broadcastRecordMutation } from "@/lib/cbs-screen";
import { sanitizeInquiryConfigRecord } from "@/lib/data-parsers";
import type { InquiryConfigRecord } from "@/lib/data-schemas";
import {
  CbsControlTable,
  type CbsOpenFunction,
  type CbsRecordOrigin,
  type CbsScreenMode,
} from "@/types";

export interface UseIcActionsOptions {
  formData: InquiryConfigRecord;
  recordId: string;
  recordOrigin: CbsRecordOrigin | null;
  setRecordOrigin: (origin: CbsRecordOrigin | null) => void;
  setMode: (mode: CbsScreenMode) => void;
  setOpenFunction: (openFunction: CbsOpenFunction | null) => void;
  handleValidate: () => boolean;
  /** The screen's read of the inquiry (`GET` + the function); false when the core no longer has it. */
  reloadRecord: (id: string, openFunction: CbsOpenFunction) => Promise<boolean>;
  resetToIdle: () => void;
}

/**
 * The inquiry designer's record actions on `useRecordLifecycle`. Only Commit needs a complete
 * definition; Hold parks work in progress, and the rest act on the stored record.
 */
export function useIcActions({
  formData,
  recordId,
  recordOrigin,
  setRecordOrigin,
  setMode,
  setOpenFunction,
  handleValidate,
  reloadRecord,
  resetToIdle,
}: UseIcActionsOptions) {
  const queryClient = useQueryClient();
  const onSuccess = React.useCallback(
    (id: string) => {
      broadcastRecordMutation(CbsControlTable.INQUIRY_CONFIG, id);
      void queryClient.invalidateQueries({ queryKey: cbsQueries.inquiryConfig.schemaRootKey });
    },
    [queryClient],
  );

  const { submitting, commit, hold, authorize, remove, reverse } = useRecordLifecycle({
    payloads: cbs.inquiryConfig,
    title: "INQUIRY",
    origin: recordOrigin,
    setOrigin: setRecordOrigin,
    setMode,
    setOpenFunction,
    reload: reloadRecord,
    onGone: resetToIdle,
    onSuccess,
  });

  return React.useMemo(() => {
    // The record key is the inquiry ID (e.g. GET.BRANCH), never the target controller
    const targetId = (): string | null => {
      const id = recordId.trim().toUpperCase();
      if (id) return id;
      toast.add({
        title: "Missing Inquiry ID",
        description: "Enter or open an inquiry ID before performing this operation.",
        type: "error",
      });
      return null;
    };
    const withId = (action: (id: string) => Promise<boolean>) => async () => {
      const id = targetId();
      if (id) await action(id);
    };
    return {
      submitting,
      handleSubmit: async () => {
        const id = targetId();
        if (id && handleValidate()) await commit(id, sanitizeInquiryConfigRecord(formData));
      },
      handleHold: withId((id) => hold(id, sanitizeInquiryConfigRecord(formData))),
      handleAuthorize: withId(authorize),
      handleDelete: withId(remove),
      handleReverse: withId(reverse),
    };
  }, [recordId, submitting, handleValidate, commit, formData, hold, authorize, remove, reverse]);
}
