"use client";

import * as React from "react";
import { toast } from "@/components/ui/toast";
import { openPurpose, resolveLoadedState } from "@/lib/cbs-record";
import { type CoreReply, isNewIdOffered, isRecordMissing } from "@/lib/data-schemas";
import {
  CBS_EDIT_MODE,
  CBS_RECORD_ORIGIN,
  type CbsOpenFunction,
  type CbsRecordOrigin,
  type CbsScreenMode,
} from "@/types";

/**
 * How a record read ended. `newId`: there is no record, and the core permits a new one with this ID.
 * A failure keeps its message (none: already reported).
 */
export type RecordReadResult =
  | { readonly result: "found" }
  | { readonly result: "missing"; readonly newId?: boolean; readonly message?: string }
  | { readonly result: "failed"; readonly message?: string };

/** How a read whose reply carried no record ended. */
export function readWithoutRecord(
  reply: Pick<CoreReply, "statusCode" | "data" | "message">,
): RecordReadResult {
  const { message } = reply;
  if (!isRecordMissing(reply)) return { result: "failed", message };
  return { result: "missing", newId: isNewIdOffered(reply), message };
}

/** The screen's read: `GET` + the open function, shows a found record and says how it ended. */
export type RecordRead = (
  recordId: string,
  openFunction: CbsOpenFunction,
) => Promise<RecordReadResult>;

export interface RecordOpenerOptions {
  /** The screen's title, for the messages */
  readonly title: string;
  readonly read: RecordRead;
  readonly setOrigin: (origin: CbsRecordOrigin | null) => void;
  readonly setMode: (mode: CbsScreenMode) => void;
  /** The function the open record was read with; re-reads use it (`null` with no record) */
  readonly setOpenFunction: (openFunction: CbsOpenFunction | null) => void;
  /** No record, and the core permits a new one (207): start an empty record with this ID */
  readonly startNew: (recordId: string) => void;
  /** No record otherwise: back to IDLE, keeping the ID in the search box */
  readonly onAbsent: (recordId: string) => void;
}

/**
 * Opens a record with a function, in `OpsForm` and every designer: one read (`GET` + the
 * function), then `resolveLoadedState` decides the origin and state (a found record in EDIT for
 * `I` or VIEW for the others, a new one in EDIT, or IDLE). A failed read changes nothing, so an
 * outage never reads as "not found".
 */
export function useRecordOpener({
  title,
  read,
  setOrigin,
  setMode,
  setOpenFunction,
  startNew,
  onAbsent,
}: RecordOpenerOptions) {
  return React.useCallback(
    async (recordId: string, openFunction: CbsOpenFunction) => {
      const id = recordId.trim();
      if (!id) return;
      const read$ = await read(id, openFunction);
      if (read$.result === "failed") {
        if (read$.message !== undefined) {
          toast.add({
            title: "Record Could Not Be Loaded",
            description: read$.message || `Failed to load record #${id}.`,
            type: "error",
          });
        }
        return;
      }
      const state = resolveLoadedState({
        found: read$.result === "found",
        newId: read$.result === "missing" && read$.newId,
        openFunction,
      });
      if (state.origin === CBS_RECORD_ORIGIN.NEW) startNew(id);
      else if (state.origin === null) onAbsent(id);
      setOrigin(state.origin);
      setOpenFunction(state.origin === null ? null : openFunction);
      setMode(state.mode);

      if (state.origin === CBS_RECORD_ORIGIN.NEW) {
        toast.add({
          title: "New Record Entry",
          description: `Record #${id} does not exist yet in ${title}: new entry started.`,
          type: "info",
        });
      } else if (state.origin === null) {
        toast.add({
          title: "Record Not Found",
          description:
            (read$.result === "missing" && read$.message) ||
            `Record #${id} does not exist in ${title}.`,
          type: "warning",
        });
      } else {
        const purpose = openPurpose(openFunction);
        const viewing = purpose ? `Opened for ${purpose}` : "Viewing Record";
        toast.add({
          title: state.mode === CBS_EDIT_MODE ? "Editing Record" : viewing,
          description: `Loaded record #${id} for ${title}.`,
          type: "success",
        });
      }
    },
    [title, read, startNew, onAbsent, setOrigin, setOpenFunction, setMode],
  );
}
