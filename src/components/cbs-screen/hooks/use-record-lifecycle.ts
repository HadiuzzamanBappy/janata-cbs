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
  /** The record is gone (after a Delete): the screen goes back to IDLE */
  readonly onGone: () => void;
  /** Runs after every successful action, before the re-read (for example, tell other windows) */
  readonly onSuccess?: (recordId: string) => void;
}

/** The record ID the core answered with (a new record may get its ID from the core), or "". */
function answeredRecordId(data: unknown): string {
  const id = data && typeof data === "object" ? (data as { recordId?: unknown }).recordId : "";
  return typeof id === "string" ? id.trim() : "";
}

/**
 * The record actions of a form, written once for `OpsForm` and every designer. Each sends one
 * request through `useIdempotentSend().sendMutation()`. On success it shows the core's message,
 * marks the record `loaded` and re-reads it: with `I` after Hold (EDIT goes on), with `A` after
 * Verify (the pending copy, still to authorize), with `S` after anything else (VIEW). When the record no longer exists, the origin is cleared and
 * `onGone` runs. A failure changes nothing (its toast comes from `cbs.send()`).
 */
export function useRecordLifecycle<TData>({
  payloads,
  title,
  origin,
  setOrigin,
  setMode,
  setOpenFunction,
  reload,
  onGone,
  onSuccess,
}: RecordLifecycleOptions<TData>) {
  const [submitting, setSubmitting] = React.useState(false);
  const { sendMutation } = useIdempotentSend();

  const run = React.useCallback(
    async (
      recordId: string,
      payload: CbsWirePayload,
      done: string,
      reread: CbsOpenFunction,
    ): Promise<boolean> => {
      setSubmitting(true);
      try {
        const res = await sendMutation(payload);
        if (!isReplyDone(res)) return false;
        const resolvedId = answeredRecordId(res.data) || recordId;
        toast.add({
          title: `Record ${done}`,
          description: res.message || `Record #${resolvedId} ${done.toLowerCase()} in ${title}.`,
          type: "success",
        });
        onSuccess?.(resolvedId);
        setOrigin(CBS_RECORD_ORIGIN.LOADED);
        setOpenFunction(reread);
        setMode(modeOfOpenFunction(reread));
        if (!(await reload(resolvedId, reread))) {
          setOrigin(null);
          setOpenFunction(null);
          onGone();
        }
        return true;
      } finally {
        setSubmitting(false);
      }
    },
    [sendMutation, title, onSuccess, setOrigin, setOpenFunction, setMode, reload, onGone],
  );

  const actions = React.useMemo(
    () => ({
      /** Commit: `PUT` + `N` for a new record, `U` for a loaded one, the whole record; then VIEW */
      commit: (recordId: string, values: TData) =>
        run(
          recordId,
          origin === CBS_RECORD_ORIGIN.NEW
            ? payloads.insert(values, { recordId })
            : payloads.update(values, { recordId }),
          "Saved",
          CbsRecordFunction.SEE,
        ),
      /** Hold: `PUT` + `H`, the whole draft; re-read with `I`, so the form stays in EDIT */
      hold: (recordId: string, values: TData) =>
        run(recordId, payloads.hold(recordId, values), "Held", CbsRecordFunction.INPUT),
      /** Verify: `PUT` + `V`; the pending copy stays open, now with this verifier */
      verify: (recordId: string) =>
        run(recordId, payloads.verify(recordId), "Verified", CbsRecordFunction.AUTHORIZE),
      authorize: (recordId: string) =>
        run(recordId, payloads.authorize(recordId), "Authorized", CbsRecordFunction.SEE),
      /** Reverse: the core treats it as a reject on a pending copy, a reversal on a live record */
      reverse: (recordId: string) =>
        run(recordId, payloads.reverse(recordId), "Reversed", CbsRecordFunction.SEE),
      remove: (recordId: string) =>
        run(recordId, payloads.delete(recordId), "Deleted", CbsRecordFunction.SEE),
    }),
    [run, origin, payloads],
  );

  return { submitting, ...actions };
}
