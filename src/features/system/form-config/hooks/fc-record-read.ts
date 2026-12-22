/**
 * @fileoverview Reads a form's two records for Form Design: its model and its layout.
 *
 * @module features/system/form-config/hooks/fc-record-read
 */

import type { QueryClient } from "@tanstack/react-query";
import { cbs, cbsQueries, ModelConfigNotFoundError } from "@/lib/cbs-client";
import { type ParsedFormConfig, parseFormConfig, readCoreRecord } from "@/lib/data-parsers";
import { isRecordMissing, isReplyDone, type ModelConfigRecord } from "@/lib/data-schemas";
import { CbsControlTable, type CbsOpenFunction } from "@/types";

export type FormRecordsRead =
  | { readonly ok: true; readonly parsed: ParsedFormConfig; readonly raw: unknown }
  | { readonly ok: false; readonly message?: string };

/**
 * The model (MODEL.DEFINITION, `GET` + `S`, read fresh; no model, no form) and the layout
 * (CONFIG.FORM, `GET` + the function it is opened with; none makes the form new). `raw` is the
 * layout reply's `data` as the core sent it. A failure keeps its message (none: already reported).
 */
export async function readFormRecords(
  queryClient: QueryClient,
  formId: string,
  recordFunction: CbsOpenFunction,
): Promise<FormRecordsRead> {
  const modelId = formId.split(",")[0].trim();
  let model: ModelConfigRecord;
  try {
    // `enabled` is observer-only, and `modelId` is already known to be non-empty
    const { enabled: _enabled, ...modelQuery } = cbsQueries.modelConfig.record(modelId);
    model = await queryClient.query({ ...modelQuery, staleTime: 0 });
  } catch (err) {
    if (err instanceof ModelConfigNotFoundError) {
      return {
        ok: false,
        message: `No model ${modelId} in ${CbsControlTable.MODEL_DEFINITION}. Create the model first.`,
      };
    }
    return { ok: false, message: err instanceof Error ? err.message : `Failed to load ${modelId}` };
  }

  let layout: Record<string, unknown> | null = null;
  let raw: unknown;
  try {
    const res = await cbs.send<unknown>(cbs.formConfig.get(formId, { recordFunction }), {
      silent: true,
    });
    const stored = isReplyDone(res) ? readCoreRecord(res.data) : undefined;
    if (stored) {
      layout = stored.record;
      raw = res.data;
    } else if (!isRecordMissing(res)) {
      return {
        ok: false,
        message: isReplyDone(res) ? `Form ${formId} could not be read.` : res.message,
      };
    }
  } catch {
    return { ok: false }; // the transport already notified the user
  }

  const parsed = parseFormConfig(model, layout);
  if (!parsed.success) return { ok: false, message: parsed.error };
  return { ok: true, parsed: parsed.data, raw };
}
