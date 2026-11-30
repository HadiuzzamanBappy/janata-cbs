"use client";

import * as React from "react";
import { useIdempotentSend } from "@/components/cbs-screen";
import { toast } from "@/components/ui/toast";
import { cbs } from "@/lib/cbs-client";
import { recordSaveData } from "@/lib/cbs-record";
import { broadcastRecordMutation } from "@/lib/cbs-screen";
import { type ApiResponse, type FormConfigRecord, isApiSuccess } from "@/lib/data-schemas";
import { CBS_IDLE_MODE, CbsRecordFunction, CbsRecordStatus, type CbsScreenMode } from "@/types";

export interface UseFormMutationsProps {
  modelCode: string;
  schema: FormConfigRecord | null;
  searchRecordId: string;
  screenMode: CbsScreenMode;
  values: Record<string, unknown>;
  /** The record as loaded (empty for a new entry); a save sends what differs from it. */
  baseline: Record<string, unknown>;
  /** The record's effective status (`resolveRecordStatus`): names a Reverse a reversal (AU) or rejection. */
  recordStatus: string;
  validate: () => boolean;
  rebaseline: () => void;
  clearForm: () => void;
  /** Re-reads the record from the core (quietly), so its audit shows what the core now holds. */
  reloadRecord: (recordId: string) => Promise<void>;
}

/**
 * Handles transactional banking mutations (Commit, Hold, Delete, Authorize/Reverse).
 */
export function useFormMutations({
  modelCode,
  schema,
  searchRecordId,
  screenMode,
  values,
  baseline,
  recordStatus,
  validate,
  rebaseline,
  clearForm,
  reloadRecord,
}: UseFormMutationsProps) {
  const [submitting, setSubmitting] = React.useState<boolean>(false);
  const { sendMutation } = useIdempotentSend();

  /**
   * Sends one mutation. On success other windows are told, then the screen returns to idle, or
   * (`stayOnRecord`, for Hold) keeps the record: the sent values become the baseline, then the
   * record is re-read so its audit (status HLD, maker, revision) is the core's, not the old one.
   */
  const executeTransaction = React.useCallback(
    async (
      targetId: string,
      operation: () => Promise<ApiResponse>,
      options: { stayOnRecord?: boolean } = {},
    ) => {
      setSubmitting(true);
      try {
        const json = await operation();
        if (!isApiSuccess(json)) return;
        broadcastRecordMutation(modelCode, targetId);
        if (options.stayOnRecord) {
          rebaseline();
          await reloadRecord(targetId);
        } else clearForm();
      } finally {
        setSubmitting(false);
      }
    },
    [modelCode, rebaseline, clearForm, reloadRecord],
  );

  const handleSubmit = React.useCallback(
    async (e?: React.SyntheticEvent) => {
      if (e) e.preventDefault();
      if (!validate()) return;
      if (!schema || !modelCode) return;

      // An amendment sends only what changed from the loaded record; a new entry (empty
      // baseline) sends every field
      const commitData = recordSaveData(baseline, values, screenMode === CbsRecordFunction.INPUT);
      const targetId = (searchRecordId || (values.id as string) || "").trim();

      await executeTransaction(targetId, () =>
        sendMutation(
          cbs.model(modelCode).save(commitData, {
            recordId: targetId,
          }),
          {
            successTitle: "Transaction Saved",
            successMessage: `Record saved successfully for ${schema.title}`,
          },
        ),
      );
    },
    [
      validate,
      schema,
      modelCode,
      screenMode,
      baseline,
      values,
      searchRecordId,
      executeTransaction,
      sendMutation,
    ],
  );

  const handleHold = React.useMemo(() => {
    if (screenMode === CBS_IDLE_MODE || !schema || !modelCode) return undefined;
    return async () => {
      const targetId = (searchRecordId || (values.id as string) || "").trim();
      await executeTransaction(
        targetId,
        () =>
          sendMutation(cbs.model(modelCode).hold(targetId, values), {
            successTitle: "Transaction Held",
            successMessage: `Record draft for ${schema.title} placed on Hold.`,
          }),
        { stayOnRecord: true },
      );
    };
  }, [screenMode, schema, modelCode, searchRecordId, values, executeTransaction, sendMutation]);

  const handleDelete = React.useMemo(() => {
    if (screenMode === CBS_IDLE_MODE || !schema || !modelCode) return undefined;
    return async () => {
      const targetId = (searchRecordId || (values.id as string) || "").trim();
      if (!targetId) {
        toast.add({
          title: "Record ID Required",
          description: "Cannot delete without a Record ID.",
          type: "warning",
        });
        return;
      }

      await executeTransaction(targetId, () =>
        sendMutation(cbs.model(modelCode).delete(targetId), {
          successTitle: "Record Deleted",
          successMessage: `Record #${targetId} marked for deletion in ${schema.title}.`,
        }),
      );
    };
  }, [screenMode, schema, modelCode, searchRecordId, values.id, executeTransaction, sendMutation]);

  // Authorize (✓✓) and Reverse (✕✓) are separate buttons: on a pending record both are offered,
  // Reverse then rejecting the request. Reverse of a live (AU) record is a reversal.
  const { handleAuthorize, handleReverse } = React.useMemo(() => {
    if (screenMode === CBS_IDLE_MODE || !schema || !modelCode) return {};
    const run = (reverse: boolean) => async () => {
      const targetId = (searchRecordId || (values.id as string) || "").trim();
      if (!targetId) {
        toast.add({
          title: "Record ID Required",
          description: "Cannot authorize, reject or reverse without a Record ID.",
          type: "warning",
        });
        return;
      }

      const payload = reverse
        ? cbs.model(modelCode).reverse(targetId)
        : cbs.model(modelCode).authorize(targetId);
      // The same effective status the action bar reads (`resolveRecordStatus`)
      const actionName = !reverse
        ? "Authorization"
        : recordStatus === CbsRecordStatus.AU
          ? "Reversal"
          : "Rejection";

      await executeTransaction(targetId, () =>
        sendMutation(payload, {
          successTitle: `${actionName} Successful`,
          successMessage: `Record #${targetId} ${actionName.toLowerCase()} completed for ${schema.title}.`,
        }),
      );
    };
    return { handleAuthorize: run(false), handleReverse: run(true) };
  }, [
    screenMode,
    schema,
    modelCode,
    searchRecordId,
    values.id,
    recordStatus,
    executeTransaction,
    sendMutation,
  ]);

  return {
    submitting,
    handleSubmit,
    handleHold,
    handleDelete,
    handleAuthorize,
    handleReverse,
  };
}
