"use client";

import * as React from "react";
import { cbs } from "@/lib/cbs-client";
import type { RecordLookupItem } from "@/lib/cbs-screen";
import { logger } from "@/lib/core-logger";
import { readCoreRecordIds } from "@/lib/data-parsers";
import { isRecordMissing, isReplyDone } from "@/lib/data-schemas";

/**
 * The record finder (`GET` + `L`, IDs only) and new record IDs (`GET` + `ID`) of a form.
 * Enforces Golden Rule 5: Zero client-side ID invention.
 *
 * @param controlName - The target CBS model/table (e.g. "USER.MGT", "ACCOUNT")
 * @param staticItems - Optional initial or predefined static items
 */
export function useRecordLookup(controlName?: string, staticItems?: RecordLookupItem[]) {
  const cleanControl = (controlName || "").split(",")[0].trim().toUpperCase();
  const [items, setItems] = React.useState<RecordLookupItem[]>(staticItems ?? []);
  const [loading, setLoading] = React.useState<boolean>(false);
  const [generatingId, setGeneratingId] = React.useState<boolean>(false);
  const [failed, setFailed] = React.useState<boolean>(false);
  const prevControlRef = React.useRef(cleanControl);

  // Reset when control/screen changes
  React.useEffect(() => {
    if (prevControlRef.current !== cleanControl) {
      prevControlRef.current = cleanControl;
      setItems(staticItems ?? []);
      setFailed(false);
      setLoading(false);
      setGeneratingId(false);
    }
  }, [cleanControl, staticItems]);

  /**
   * Action 2: one page of record IDs from the core (`searchIds`, `GET` + `L`).
   * The core handles prefix matching and sorting. `pending` lists the records waiting for approval
   * instead of the live ones, for a checker to find. `failed` says the core didn't answer the
   * list (some models keep no pending copies), so an empty list isn't read as "nothing there".
   */
  const fetchRecordList = React.useCallback(
    async (query?: string, pending = false) => {
      if (!cleanControl || loading) return;

      setLoading(true);

      try {
        const payload = cbs.model(cleanControl).searchIds({ idQuery: query, pending });
        const res = await cbs.send<unknown>(payload, { silent: true });
        const mapped: RecordLookupItem[] = isReplyDone(res)
          ? readCoreRecordIds(res.data)
              .map((id) => id.trim())
              .filter(Boolean)
              .map((id) => ({ id }))
          : [];
        setItems(mapped.length > 0 || pending ? mapped : (staticItems ?? []));
        setFailed(!isReplyDone(res) && !isRecordMissing(res));
      } catch (err: unknown) {
        logger
          .withContext("RECORD_LOOKUP")
          .warn(`Failed to fetch records for ${cleanControl}`, err);
        setItems(pending ? [] : (staticItems ?? []));
        setFailed(true);
      } finally {
        setLoading(false);
      }
    },
    [cleanControl, loading, staticItems],
  );

  /**
   * Action 3: a new record ID from the core (`GET` + `ID`). The core decides whether to accept a
   * typed candidate, reject it or generate one, so its answer is the only source of the ID: a
   * failure shows the core's message and returns "" (never the candidate).
   */
  const fetchNewRecordId = React.useCallback(
    async (candidateId?: string): Promise<string> => {
      if (!cleanControl) return "";

      setGeneratingId(true);
      try {
        // The wire schema trims and upper-cases the candidate; a blank one asks for the next free ID
        const payload = cbs.model(cleanControl).getNewId({ recordId: candidateId });
        const res = await cbs.send<{ recordId?: string }>(payload);
        return isReplyDone(res) ? String(res.data?.recordId ?? "").trim() : "";
      } catch (err: unknown) {
        logger
          .withContext("RECORD_LOOKUP")
          .warn(`New record ID request failed for ${cleanControl}`, err);
        return "";
      } finally {
        setGeneratingId(false);
      }
    },
    [cleanControl],
  );

  return {
    items,
    loading,
    generatingId,
    failed,
    fetchRecordList,
    fetchNewRecordId,
  };
}
