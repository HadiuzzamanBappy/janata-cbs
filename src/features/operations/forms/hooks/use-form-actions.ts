"use client";

import * as React from "react";
import { type RecordReadResult, readWithoutRecord, useRecordEditor } from "@/components/cbs-screen";
import { cbs } from "@/lib/cbs-client";
import { normalizeRecordDates } from "@/lib/cbs-form-spec";
import { useRecordMutationSubscriber } from "@/lib/cbs-screen";
import { readReplyRecord } from "@/lib/data-parsers";
import type { FormConfigRecord } from "@/lib/data-schemas";
import { CBS_IDLE_MODE, type CbsOpenFunction, CbsRecordFunction } from "@/types";
import type { useFormState } from "./use-form-state";

export interface UseFormActionsProps {
  modelCode: string;
  /** The form's FORM.SCHEMA record: its level goes with every write (none = the model's own level) */
  formName?: string;
  schema: FormConfigRecord | null;
  form: ReturnType<typeof useFormState>;
}

/** The record is stored as the form holds it. */
const asStored = (values: Record<string, unknown>) => values;

/**
 * Opens and saves the form's record on `useRecordEditor`. Every open is one `GET` + its function:
 * `S` to view, `I` to edit (the core locks the record), `A`, `D` or `R` from a typed letter.
 */
export function useFormActions({ modelCode, formName, schema, form }: UseFormActionsProps) {
  const { persistence, hydrate, startNew, clearForm, validate } = form;
  const { recordId, setRecordId, mode, openFunction } = persistence;
  const payloads = React.useMemo(() => cbs.model(modelCode, { formName }), [modelCode, formName]);

  /** One `GET` + the function: a found record is hydrated (dates to ISO once, here). */
  const read = React.useCallback(
    async (id: string, recordFunction: CbsOpenFunction): Promise<RecordReadResult> => {
      if (!schema || !modelCode) return { result: "failed" };
      try {
        const res = await cbs.send<unknown>(payloads.get(id, { recordFunction }), { silent: true });
        const found = readReplyRecord(res);
        if (!found) return readWithoutRecord(res);
        setRecordId(id);
        hydrate(normalizeRecordDates(schema, found.record));
        return { result: "found" };
      } catch {
        // cbs.send already reported it (session expiry) or it was aborted
        return { result: "failed" };
      }
    },
    [schema, modelCode, payloads, setRecordId, hydrate],
  );

  // Another window changed this record: show what the core now holds, read the same way
  useRecordMutationSubscriber((mutation) => {
    const openId = recordId.trim().toUpperCase();
    if (mode !== CBS_IDLE_MODE && mutation.recordId === openId) {
      void read(openId, openFunction ?? CbsRecordFunction.SEE);
    }
  }, modelCode);

  return useRecordEditor({
    title: schema?.title ?? modelCode,
    payloads,
    persistence,
    read,
    startNew,
    resetToIdle: clearForm,
    validate,
    validMessage: `All rules validated for ${schema?.title ?? modelCode}`,
    toStored: asStored,
    ready: schema !== null,
  });
}
