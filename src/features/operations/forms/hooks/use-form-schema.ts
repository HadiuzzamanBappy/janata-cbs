"use client";

import { useQuery } from "@tanstack/react-query";
import * as React from "react";
import { buildOperationalForm, cbsQueries } from "@/lib/cbs-client";
import type { FormConfigRecord } from "@/lib/data-schemas";

export interface UseFormSchemaResult {
  schema: FormConfigRecord | null;
  loading: boolean;
  error: string | null;
  refetch: () => Promise<unknown>;
}

const messageOf = (err: unknown): string | null =>
  err instanceof Error ? err.message : err ? String(err) : null;

/**
 * An operational form: its layout (CONFIG.FORM) and its model (MODEL.DEFINITION, the part of the form
 * ID before the comma) read separately and cached once each, then built together.
 */
export function useFormSchema(command: string): UseFormSchemaResult {
  const form = useQuery(cbsQueries.formConfig.schema(command));
  const model = useQuery(cbsQueries.modelConfig.record(command));

  const built = React.useMemo(() => {
    if (!form.data || !model.data) return { schema: null, error: null };
    try {
      return { schema: buildOperationalForm(command, model.data, form.data), error: null };
    } catch (err) {
      return { schema: null, error: messageOf(err) };
    }
  }, [command, form.data, model.data]);

  const { refetch: refetchForm } = form;
  const { refetch: refetchModel } = model;
  const refetch = React.useCallback(
    () => Promise.all([refetchForm(), refetchModel()]),
    [refetchForm, refetchModel],
  );

  return {
    schema: built.schema,
    loading: form.isLoading || model.isLoading,
    error: messageOf(form.error) ?? messageOf(model.error) ?? built.error,
    refetch,
  };
}
