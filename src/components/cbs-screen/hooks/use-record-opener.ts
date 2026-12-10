"use client";

import * as React from "react";
import { toast } from "@/components/ui/toast";
import { useCbsAccess } from "@/hooks";
import { resolveLoadedState } from "@/lib/cbs-record";
import {
  CBS_EDIT_MODE,
  CBS_RECORD_ORIGIN,
  CbsRecordFunction,
  type CbsRecordOrigin,
  type CbsScreenMode,
} from "@/types";

/** How a record read (`GET` + `S`) ended. A failure keeps its message (none: already reported). */
export type RecordReadResult =
  | { readonly result: "found" }
  | { readonly result: "missing"; readonly message?: string }
  | { readonly result: "failed"; readonly message?: string };

export interface RecordOpenerOptions {
  /** The screen's title, for the messages */
  readonly title: string;
  /** The screen's read: shows a found record (values, baseline) and says how it ended */
  readonly read: (recordId: string) => Promise<RecordReadResult>;
  readonly setOrigin: (origin: CbsRecordOrigin | null) => void;
  readonly setMode: (mode: CbsScreenMode) => void;
  /** No record and EDIT asked for: start an empty new record with this ID */
  readonly startNew: (recordId: string) => void;
  /** No record otherwise: back to IDLE, keeping the ID in the search box */
  readonly onAbsent: (recordId: string) => void;
}

/**
 * Opens a record in the state asked for, in `OpsForm` and every designer: one read, then
 * `resolveLoadedState` decides the origin and state (a found record in EDIT or VIEW, a new one in
 * EDIT, or IDLE). A failed read changes nothing, so an outage never reads as "not found".
 */
export function useRecordOpener({
  title,
  read,
  setOrigin,
  setMode,
  startNew,
  onAbsent,
}: RecordOpenerOptions) {
  const { hasFunctionRight } = useCbsAccess();

  return React.useCallback(
    async (recordId: string, requested: CbsScreenMode) => {
      const id = recordId.trim();
      if (!id) return;
      const read$ = await read(id);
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
        requested,
        canUpdate: hasFunctionRight(CbsRecordFunction.UPDATE),
      });
      if (state.origin === CBS_RECORD_ORIGIN.NEW) startNew(id);
      else if (state.origin === null) onAbsent(id);
      setOrigin(state.origin);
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
        toast.add({
          title: state.mode === CBS_EDIT_MODE ? "Editing Record" : "Viewing Record",
          description: state.reason ?? `Loaded record #${id} for ${title}.`,
          type: state.reason ? "warning" : "success",
        });
      }
    },
    [title, read, hasFunctionRight, startNew, onAbsent, setOrigin, setMode],
  );
}
