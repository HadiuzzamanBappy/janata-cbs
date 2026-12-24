"use client";

import * as React from "react";
import { FormRenderer } from "@/components/cbs-form-engine";
import { CbsErrorState, CbsScreenScaffold } from "@/components/cbs-screen";
import { isRecordEditable, resolveRecordStatus } from "@/lib/cbs-access";
import { formConfigRecordId } from "@/lib/cbs-client";
import {
  type CbsScreenProps,
  createCopyPasteActions,
  getDefaultMoreActions,
} from "@/lib/cbs-screen";
import { readAuditStamp } from "@/lib/data-parsers";
import { CBS_EDIT_MODE } from "@/types";
import { FormSkeleton } from "./components/form-skeleton";
import { useFormActions } from "./hooks/use-form-actions";
import { useFormSchema } from "./hooks/use-form-schema";
import { useFormState } from "./hooks/use-form-state";

/**
 * Operational Form Shell (OpsForm).
 * Coordinates CbsScreenScaffold with FormRenderer.
 * 100% Lean, Zero dead/legacy code, Zero magic strings.
 */
export function OpsForm({ command, tabId }: CbsScreenProps) {
  const modelCode = (command || "").split(",")[0].trim().toUpperCase();

  // 1. Authoritative CBS Form & Model Schema Resolver
  const { schema, loading, error, refetch } = useFormSchema(command);

  // 2. Draft values, errors, dirty tracking, and tab persistence via useCbsPersistence
  const form = useFormState({ schema, tabId });
  const { persistence, values, setValue, setValues, errors, clearForm, revertForm } = form;
  const { recordId, mode, recordOrigin, openFunction, isDirty } = persistence;

  // 3. Opening, new entries, Validate and the record actions, each followed by a re-read
  const formName = formConfigRecordId(command);
  const actions = useFormActions({ modelCode, formName, schema, form });

  // The record's audit stamp as the core sent it; its status is the core's, or NEW for a new record.
  // Parsed once per loaded record: typing changes `values`, never its `auditData`.
  const audit = React.useMemo(() => readAuditStamp(values.auditData), [values.auditData]);

  const validationErrors = React.useMemo(() => {
    return Object.entries(errors).map(([fieldName, msg]) => ({
      id: fieldName,
      tab: modelCode || "GENERAL",
      fieldKey: fieldName,
      message: msg,
    }));
  }, [errors, modelCode]);

  if (loading) return <FormSkeleton />;

  if (error || !schema) {
    return (
      <CbsErrorState
        title="Failed to Resolve Form Specification"
        message={error || `No form for command "${command}" in CONFIG.FORM`}
        command={command}
        onRetry={refetch}
      />
    );
  }

  return (
    <CbsScreenScaffold
      variant="form"
      title={schema.title}
      commandCode={command.trim().toUpperCase()}
      mode={mode}
      recordOrigin={recordOrigin}
      openFunction={openFunction}
      recordId={recordId}
      isDirty={isDirty}
      auditContext={audit}
      onRecordIdChange={persistence.setRecordId}
      onOpen={actions.openRecord}
      onCreateNew={actions.handleCreateNew}
      onReturnToSearch={clearForm}
      onHold={actions.handleHold}
      onDelete={actions.handleDelete}
      onVerify={actions.handleVerify}
      onAuthorize={actions.handleAuthorize}
      onReverse={actions.handleReverse}
      onReset={mode === CBS_EDIT_MODE ? revertForm : undefined}
      onSubmit={actions.handleSubmit}
      onValidate={actions.handleValidate}
      submitting={actions.submitting}
      validationErrors={validationErrors}
      availableItems={[]}
      moreActions={[
        ...createCopyPasteActions({
          code: modelCode,
          getValues: () => values,
          canPaste: () => mode === CBS_EDIT_MODE,
          onPaste: (copied) =>
            setValues({
              ...copied,
              ...(values.auditData !== undefined ? { auditData: values.auditData } : {}),
            }),
        }),
        ...getDefaultMoreActions(modelCode),
      ]}
    >
      <FormRenderer
        frmElements={schema.frmElements}
        values={values}
        onChange={setValue}
        errors={errors}
        disabled={actions.submitting || !isRecordEditable(mode)}
        mode={mode}
        audit={audit}
        auditStatus={resolveRecordStatus(audit, recordOrigin)}
        showAuditSection
      />
    </CbsScreenScaffold>
  );
}
