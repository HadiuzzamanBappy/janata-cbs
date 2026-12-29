"use client";

import * as React from "react";
import { toast } from "@/components/ui/toast";
import { CBS_RECORD_ACTION, resolveRecordStatus } from "@/lib/cbs-access";
import type { CbsModelPayloadFactory } from "@/lib/cbs-client";
import { reopenFunction } from "@/lib/cbs-record";
import { broadcastRecordMutation } from "@/lib/cbs-screen";
import { readAuditStamp } from "@/lib/data-parsers";
import {
  CBS_EDIT_MODE,
  CBS_IDLE_MODE,
  CBS_RECORD_ORIGIN,
  type CbsOpenFunction,
  CbsRecordFunction,
  CbsRecordStatus,
} from "@/types";
import type { UseCbsPersistenceReturn } from "./use-cbs-persistence";
import { useRecordLifecycle } from "./use-record-lifecycle";
import { type RecordRead, useRecordOpener } from "./use-record-opener";

export interface RecordEditorOptions<TRecord, TData> {
  /** The screen's title, for the messages */
  readonly title: string;
  /** The screen's payload factory (`cbs.model(code)`, `cbs.formConfig`...) */
  readonly payloads: CbsModelPayloadFactory<TData>;
  /** The screen's `useCbsPersistence` */
  readonly persistence: UseCbsPersistenceReturn<TRecord>;
  /**
   * The screen's read (`GET` + the function). A found record is shown there: `setRecordId(id)`
   * first, then `hydrate(record)`, so a draft of another record never survives it.
   */
  readonly read: RecordRead;
  /** Shows the empty record a new entry starts from */
  readonly startNew: (recordId: string) => void;
  /** Back to IDLE with nothing open */
  readonly resetToIdle: () => void;
  /** Shows any issues; true when the record may be saved. Hold never asks it. */
  readonly validate: () => boolean;
  /** What the Validate button says when there are no issues */
  readonly validMessage: string;
  /** The record as the core stores it, for Commit and Hold */
  readonly toStored: (record: TRecord) => TData;
  /** Runs after every successful action, once other windows were told (refetch what depends on it) */
  readonly onSuccess?: (recordId: string) => void;
  /** False while the screen can't read yet (a form still loading its spec) */
  readonly ready?: boolean;
  /** Read a carried-in new entry too: Form Design needs its model. Others have nothing to read. */
  readonly readsNewEntry?: boolean;
}

/**
 * Everything a screen that edits one record does with it, written once for `OpsForm` and every
 * designer: the first read, opening, a new entry, and every button on the open record
 * (`recordActions`, handed whole to `CbsScreenScaffold`), with the re-read after each. A screen
 * gives only what is its own: how it reads, shows, checks and serializes its record.
 */
export function useRecordEditor<TRecord extends Record<string, unknown>, TData>({
  title,
  payloads,
  persistence,
  read,
  startNew,
  resetToIdle,
  validate,
  validMessage,
  toStored,
  onSuccess,
  ready = true,
  readsNewEntry = false,
}: RecordEditorOptions<TRecord, TData>) {
  const {
    recordId,
    setRecordId,
    setMode,
    recordOrigin,
    setRecordOrigin,
    openFunction,
    setOpenFunction,
    formData,
    resolvedInitialId,
    resolvedInitialMode,
  } = persistence;
  const [loading, setLoading] = React.useState(false);

  const startEntry = React.useCallback(
    (id: string) => {
      setRecordId(id);
      startNew(id);
    },
    [setRecordId, startNew],
  );

  /** No such record: back to IDLE, keeping the ID in the search box. */
  const idleWithId = React.useCallback(
    (id: string) => {
      resetToIdle();
      setRecordId(id);
    },
    [resetToIdle, setRecordId],
  );

  const open = useRecordOpener({
    title,
    read,
    setOrigin: setRecordOrigin,
    setMode,
    setOpenFunction,
    startNew: startEntry,
    onAbsent: idleWithId,
  });

  const openRecord = React.useCallback(
    async (id: string, withFunction: CbsOpenFunction) => {
      setLoading(true);
      try {
        await open(id.trim().toUpperCase(), withFunction);
      } finally {
        setLoading(false);
      }
    },
    [open],
  );

  // Opened with a record (a typed command, a reopened tab or popup): read it once, with the function
  // it was opened with. A new entry carried in stays as it is: the core has nothing to read yet.
  const firstReadDone = React.useRef(false);
  React.useEffect(() => {
    if (!ready || firstReadDone.current) return;
    firstReadDone.current = true;
    if (!resolvedInitialId || resolvedInitialMode === CBS_IDLE_MODE) return;
    if (recordOrigin === CBS_RECORD_ORIGIN.NEW && !readsNewEntry) return;
    void openRecord(resolvedInitialId, reopenFunction(openFunction, resolvedInitialMode));
  }, [
    ready,
    readsNewEntry,
    resolvedInitialId,
    resolvedInitialMode,
    recordOrigin,
    openFunction,
    openRecord,
  ]);

  /** A new record with the ID the core gave (`GET` + `ID`): origin `new`, EDIT. */
  const handleCreateNew = (newId?: string) => {
    const id = (newId ?? "").trim().toUpperCase();
    if (!id) return;
    startEntry(id);
    setRecordOrigin(CBS_RECORD_ORIGIN.NEW);
    setOpenFunction(CbsRecordFunction.INPUT);
    setMode(CBS_EDIT_MODE);
    toast.add({
      title: "New Record Entry",
      description: `New record #${id} for ${title}`,
      type: "info",
    });
  };

  const { submitting, commit, hold, verify, authorize, reject, remove } = useRecordLifecycle({
    payloads,
    title,
    origin: recordOrigin,
    setOrigin: setRecordOrigin,
    setMode,
    setOpenFunction,
    reload: async (id, withFunction) => (await read(id, withFunction)).result !== "missing",
    onGone: resetToIdle,
    onSuccess: (id) => {
      broadcastRecordMutation(payloads.controlName, id);
      onSuccess?.(id);
    },
  });

  /** Runs an action on the open record, or says that there is none. */
  const onOpenRecord = (action: (id: string) => Promise<unknown>) => async () => {
    const id = recordId.trim().toUpperCase();
    if (id) {
      await action(id);
      return;
    }
    toast.add({
      title: "Record ID Required",
      description: "Enter or select a Record ID first.",
      type: "warning",
    });
  };

  /** What each button on the open record runs; a new button is one entry here. */
  const recordActions = {
    [CBS_RECORD_ACTION.COMMIT]: onOpenRecord(
      async (id) => validate() && commit(id, toStored(formData)),
    ),
    // The local rules only: the core has no request that checks a record without saving it
    [CBS_RECORD_ACTION.VALIDATE]: () => {
      if (!validate()) return;
      toast.add({ title: "Form Check Passed", description: validMessage, type: "success" });
    },
    // Hold parks the work in progress: the draft is sent unvalidated
    [CBS_RECORD_ACTION.HOLD]: onOpenRecord((id) => hold(id, toStored(formData))),
    [CBS_RECORD_ACTION.VERIFY]: onOpenRecord(verify),
    [CBS_RECORD_ACTION.AUTHORIZE]: onOpenRecord(authorize),
    [CBS_RECORD_ACTION.REJECT]: onOpenRecord(reject),
    [CBS_RECORD_ACTION.DELETE]: onOpenRecord((id) => {
      const status = resolveRecordStatus(readAuditStamp(formData.auditData), recordOrigin);
      return remove(id, status === CbsRecordStatus.IHLD);
    }),
  };

  return {
    loading,
    submitting,
    openRecord,
    handleCreateNew,
    recordActions,
  };
}
