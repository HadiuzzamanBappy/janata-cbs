"use client";

import * as React from "react";
import { toast } from "@/components/ui/toast";
import { logger } from "@/lib/core-logger";
import type { FilterCriteriaMap, InquiryConfigRecord, InquiryResult } from "@/lib/data-schemas";
import { runInquiry } from "../run-inquiry";

/** A run's outcome; `aborted` means a newer run or an unmount superseded it (nothing was shown). */
export type InquiryRunOutcome =
  | { readonly status: "ok"; readonly result: InquiryResult }
  | { readonly status: "failed" | "aborted" };

export interface InquiryRunner {
  readonly run: (criteria: FilterCriteriaMap, curPage?: number) => Promise<InquiryRunOutcome>;
  readonly running: boolean;
}

/**
 * The one toast of a run: the page shown ("No more records" past the last one), or, for an
 * inquiry without paging, the match count, warning when more records exist than one page holds.
 */
function runToast(result: InquiryResult, curPage: number, paged: boolean) {
  const count = result.rows.length;
  if (!paged && result.hasMore) {
    return {
      title: "Query Executed",
      description: `Showing the first ${count} records. Narrow the filters to see the rest.`,
      type: "warning" as const,
    };
  }
  const description = !paged
    ? `Matched ${count} record(s)`
    : count === 0 && curPage > 1
      ? "No more records"
      : `Page ${curPage}: ${count} record(s)`;
  return { title: "Query Executed", description, type: "info" as const };
}

const FAILED: InquiryRunOutcome = { status: "failed" };
const ABORTED: InquiryRunOutcome = { status: "aborted" };

/**
 * Runs a saved inquiry for one screen, one query at a time: a new run aborts the one in flight and
 * an unmount aborts the last, so a late response never replaces a newer one. Each run raises
 * exactly one toast (`runToast`, or the failure); an abort
 * is silent.
 */
export function useInquiryRunner(
  inquiryId: string,
  config: InquiryConfigRecord | null,
): InquiryRunner {
  const controllerRef = React.useRef<AbortController | null>(null);
  const [running, setRunning] = React.useState(false);

  React.useEffect(() => () => controllerRef.current?.abort(), []);

  const run = React.useCallback(
    async (criteria: FilterCriteriaMap, curPage = 1): Promise<InquiryRunOutcome> => {
      if (!config || !inquiryId) return FAILED;
      controllerRef.current?.abort();
      const controller = new AbortController();
      controllerRef.current = controller;
      setRunning(true);
      try {
        const result = await runInquiry(inquiryId, config, criteria, controller.signal, curPage);
        if (controller.signal.aborted) return ABORTED;
        toast.add(runToast(result, curPage, Boolean(config.INQInfo.showPagination)));
        return { status: "ok", result };
      } catch (err) {
        // An abort was superseded on purpose; UNAUTHORIZED is already handled by the transport
        if (controller.signal.aborted) return ABORTED;
        if (err instanceof Error && err.message === "UNAUTHORIZED") return FAILED;
        logger.withContext("INQUIRY").warn("Inquiry query failed", err);
        toast.add({
          title: "Query Failed",
          description: err instanceof Error ? err.message : "Backend query failed",
          type: "destructive",
        });
        return FAILED;
      } finally {
        if (controllerRef.current === controller) {
          controllerRef.current = null;
          setRunning(false);
        }
      }
    },
    [inquiryId, config],
  );

  return { run, running };
}
