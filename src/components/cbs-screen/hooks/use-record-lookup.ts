"use client";

import * as React from "react";
import { cbs } from "@/lib/cbs-client";
import type { RecordLookupItem } from "@/lib/cbs-screen";
import { logger } from "@/lib/core-logger";
import { unwrapRecordsPayload } from "@/lib/data-parsers";
import { isApiSuccess } from "@/lib/data-schemas";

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
  const [hasFetched, setHasFetched] = React.useState<boolean>(false);
  const prevControlRef = React.useRef(cleanControl);

  // Reset when control/screen changes
  React.useEffect(() => {
    if (prevControlRef.current !== cleanControl) {
      prevControlRef.current = cleanControl;
      setItems(staticItems ?? []);
      setHasFetched(false);
      setLoading(false);
      setGeneratingId(false);
    }
  }, [cleanControl, staticItems]);

  /**
   * Action 2: one page of record IDs from the core (`searchIds`, `GET` + `L`).
   * The core handles prefix matching and sorting.
   */
  const fetchRecordList = React.useCallback(
    async (query?: string) => {
      if (!cleanControl || loading) return;

      setLoading(true);

      try {
        const payload = cbs.model(cleanControl).searchIds({ recordId: query?.trim() });
        const res = await cbs.send<unknown>(payload, { silent: true });

        if (isApiSuccess(res) && res.data) {
          const raw = unwrapRecordsPayload(res.data);
          const list =
            Array.isArray(raw) && raw.length > 0 ? raw : Array.isArray(res.data) ? res.data : [];

          const mapped: RecordLookupItem[] = list
            .map((item) =>
              typeof item === "string"
                ? item.trim()
                : typeof item === "object" && item
                  ? String(
                      (item as Record<string, unknown>).id ||
                        (item as Record<string, unknown>).recordId ||
                        "",
                    ).trim()
                  : "",
            )
            .filter(Boolean)
            .map((id) => ({ id }));

          setItems(mapped.length > 0 ? mapped : (staticItems ?? []));
        } else {
          setItems(staticItems ?? []);
        }
      } catch (err: unknown) {
        logger
          .withContext("RECORD_LOOKUP")
          .warn(`Failed to fetch records for ${cleanControl}`, err);
        setItems(staticItems ?? []);
      } finally {
        setLoading(false);
        setHasFetched(true);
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
      const cleanCandidate = (candidateId || "").trim().toUpperCase();
      if (!cleanControl) return "";

      setGeneratingId(true);
      try {
        const payload = cbs.model(cleanControl).getNewId({ recordId: cleanCandidate || undefined });
        const res = await cbs.send<{ recordId?: string }>(payload);
        return isApiSuccess(res) ? String(res.data?.recordId ?? "").trim() : "";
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
    hasFetched,
    fetchRecordList,
    fetchNewRecordId,
  };
}
