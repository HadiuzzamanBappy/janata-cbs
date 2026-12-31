"use client";

import * as React from "react";
import { toast } from "@/components/ui/toast";
import type { CbsModelPayloadFactory } from "@/lib/cbs-client";
import { modeOfOpenFunction } from "@/lib/cbs-record";
import { type CbsWirePayload, isReplyDone } from "@/lib/data-schemas";
import {
  CBS_RECORD_ORIGIN,
  type CbsOpenFunction,
  CbsRecordFunction,
  type CbsRecordOrigin,
  type CbsScreenMode,
} from "@/types";
import { useIdempotentSend } from "./use-idempotent-send";

export interface RecordLifecycleOptions<TData> {
  /** The screen's payload factory (`cbs.model(code)`, `cbs.formConfig`...) */
  readonly payloads: CbsModelPayloadFactory<TData>;
  /** The screen's title, for the success message when the core sends none */
  readonly title: string;
  /** Where the open record came from: Commit inserts a `new` one and updates a `loaded` one */
  readonly origin: CbsRecordOrigin | null;
  readonly setOrigin: (origin: CbsRecordOrigin | null) => void;
  readonly setMode: (mode: CbsScreenMode) => void;
  readonly setOpenFunction: (openFunction: CbsOpenFunction | null) => void;
  /**
   * The screen's own read of the record (`GET` + the function), which shows what the core now
   * holds. Resolves false only when the core no longer has the record.
   */
  readonly reload: (recordId: string, openFunction: CbsOpenFunction) => Promise<boolean>;
  /** Back to IDLE with nothing open: after a Commit, or when the record is gone (after a Delete) */
  readonly resetToIdle: () => void;
  /** Runs after every successful action, before the re-read (for example, tell other windows) */
  readonly onSuccess?: (recordId: string) => void;
}

/** What the operator reads once an action went through: the title, and the text when the core sends none. */
interface DoneMessage {
  readonly title: string;
  readonly text: string;
}

const DONE = {
  SAVED: { title: "Record Saved", text: "saved" },
  HELD: { title: "Record Held", text: "held" },
  VERIFIED: { title: "Record Verified", text: "verified" },
  AUTHORIZED: { title: "Record Authorized", text: "authorized" },
  REJECTED: { title: "Record Rejected", text: "rejected" },
  // Not "Deleted": the core may ask a checker to approve it first
  DELETE_SENT: { title: "Delete Sent", text: "sent for deletion" },
  DISCARDED: { title: "Draft Discarded", text: "draft discarded" },
} as const satisfies Record<string, DoneMessage>;

/** The record ID the core answered with (a new record may get its ID from the core), or "". */
function answeredRecordId(data: unknown): string {
  const id = data && typeof data === "object" ? (data as { recordId?: unknown }).recordId : "";
  return typeof id === "string" ? id.trim() : "";
}

/**
 * The record actions of a form, written once for `OpsForm` and every designer. Each sends one
 * request through `useIdempotentSend().sendMutation()`. On success it shows the core's message.
 * A Commit then closes the record: IDLE, with no re-read. The others mark it `loaded` and re-read
 * it: with `I` after Hold (EDIT goes on), with `A` after Verify (the pending copy, still to
 * authorize), with `S` after anything else (VIEW), or go to IDLE when the record no longer exists.
 * A failure changes nothing (its toast comes from `cbs.send()`).
 */
export function useRecordLifecycle<TData>({
  payloads,
  title,
  origin,
  setOrigin,
  setMode,
  setOpenFunction,
  reload,
  resetToIdle,
  onSuccess,
}: RecordLifecycleOptions<TData>) {
  const [submitting, setSubmitting] = React.useState(false);
  const { sendMutation } = useIdempotentSend();

  const run = React.useCallback(
    async (
      recordId: string,
      payload: CbsWirePayload,
      done: DoneMessage,
      /** The function to re-read the record with; `null` closes it */
      reread: CbsOpenFunction | null,
    ): Promise<boolean> => {
      setSubmitting(true);
      try {
        const res = await sendMutation(payload);
        if (!isReplyDone(res)) return false;
        const resolvedId = answeredRecordId(res.data) || recordId;
        toast.add({
          title: done.title,
          description: res.message || `Record #${resolvedId} ${done.text} in ${title}.`,
          type: "success",
        });
        onSuccess?.(resolvedId);
        if (reread) {
          setOrigin(CBS_RECORD_ORIGIN.LOADED);
          setOpenFunction(reread);
          setMode(modeOfOpenFunction(reread));
          if (await reload(resolvedId, reread)) return true;
        }
        setOrigin(null);
        setOpenFunction(null);
        resetToIdle();
        return true;
      } finally {
        setSubmitting(false);
      }
    },
    [sendMutation, title, onSuccess, setOrigin, setOpenFunction, setMode, reload, resetToIdle],
  );

  const actions = React.useMemo(
    () => ({
      /** Commit: `PUT` + `N` for a new record, `U` for a loaded one, the whole record; then IDLE */
      commit: (recordId: string, values: TData) =>
        run(
          recordId,
          origin === CBS_RECORD_ORIGIN.NEW
            ? payloads.insert(values, { recordId })
            : payloads.update(values, { recordId }),
          DONE.SAVED,
          null,
        ),
      /** Hold: `PUT` + `H`, the whole draft; re-read with `I`, so the form stays in EDIT */
      hold: (recordId: string, values: TData) =>
        run(recordId, payloads.hold(recordId, values), DONE.HELD, CbsRecordFunction.INPUT),
      /** Verify: `PUT` + `V`; the pending copy stays open, now with this verifier */
      verify: (recordId: string) =>
        run(recordId, payloads.verify(recordId), DONE.VERIFIED, CbsRecordFunction.AUTHORIZE),
      authorize: (recordId: string) =>
        run(recordId, payloads.authorize(recordId), DONE.AUTHORIZED, CbsRecordFunction.SEE),
      /** Reject: `REV` + `R` drops the pending copy; then the live one shows, if there is one */
      reject: (recordId: string) =>
        run(recordId, payloads.reverse(recordId), DONE.REJECTED, CbsRecordFunction.SEE),
      /** Delete, or discard one's own held draft: `DEL` + `D` for both, the core picks the copy */
      remove: (recordId: string, isHeldDraft: boolean) =>
        run(
          recordId,
          payloads.delete(recordId),
          isHeldDraft ? DONE.DISCARDED : DONE.DELETE_SENT,
          CbsRecordFunction.SEE,
        ),
    }),
    [run, origin, payloads],
  );

  return { submitting, ...actions };
}
