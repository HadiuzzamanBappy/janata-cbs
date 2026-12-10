"use client";

import * as React from "react";
import { FormRenderer } from "@/components/cbs-form-engine";
import { CbsErrorState, CbsScreenScaffold } from "@/components/cbs-screen";
import { isRecordEditable, resolveRecordStatus } from "@/lib/cbs-access";
import {
  type CbsScreenProps,
  createCopyPasteActions,
  getDefaultMoreActions,
} from "@/lib/cbs-screen";
import type { AuditData } from "@/lib/data-schemas";
import { CBS_EDIT_MODE } from "@/types";
import { FormSkeleton } from "./components/form-skeleton";
import { useFormActions } from "./hooks/use-form-actions";
import { useFormMutations } from "./hooks/use-form-mutations";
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
  const {
    screenMode,
    setScreenMode,
    recordOrigin,
    setRecordOrigin,
    openFunction,
    setOpenFunction,
    searchRecordId,
    setSearchRecordId,
    values,
    setValue,
    setValues,
    hydrate,
    errors,
    isDirty,
    validate,
    clearForm,
    revertForm,
  } = useFormState({ schema, tabId });

  // 3. CBS Navigation & Operator Actions
  const actions = useFormActions({
    modelCode,
    schema,
    searchRecordId,
    setSearchRecordId,
    screenMode,
    setScreenMode,
    recordOrigin,
    setRecordOrigin,
    openFunction,
    setOpenFunction,
    isDirty,
    hydrate,
    clearForm,
    validate,
  });

  // The record's audit as the core sent it; its status is the core's, or NEW for a new record
  const loadedAudit = values.auditData as AuditData | undefined;
  const recordStatus = resolveRecordStatus(loadedAudit, recordOrigin);
  const shownAudit: AuditData = {
    ...loadedAudit,
    recStatus: (recordStatus || undefined) as AuditData["recStatus"],
  };

  // 4. Record actions (Commit, Hold, Delete, Authorize, Reverse), each followed by a re-read
  const mutations = useFormMutations({
    modelCode,
    schema,
    searchRecordId,
    values,
    recordOrigin,
    setRecordOrigin,
    setScreenMode,
    setOpenFunction,
    validate,
    clearForm,
    reloadRecord: actions.reloadRecord,
  });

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
      mode={screenMode}
      recordOrigin={recordOrigin}
      recordId={searchRecordId}
      isDirty={isDirty}
      auditContext={loadedAudit}
      onRecordIdChange={setSearchRecordId}
      onRecordSearch={(query: string) => actions.handleAmend(query)}
      onCreateNew={actions.handleCreateNew}
      onAmend={actions.handleAmend}
      onView={actions.handleView}
      onEdit={actions.handleEdit}
      onReturnToSearch={clearForm}
      onHold={mutations.handleHold}
      onDelete={mutations.handleDelete}
      onAuthorize={mutations.handleAuthorize}
      onReverse={mutations.handleReverse}
      onReset={screenMode === CBS_EDIT_MODE ? revertForm : undefined}
      onSubmit={mutations.handleSubmit}
      onValidate={actions.handleValidate}
      submitting={mutations.submitting}
      validationErrors={validationErrors}
      availableItems={[]}
      moreActions={[
        ...createCopyPasteActions({
          code: modelCode,
          getValues: () => values,
          canPaste: () => screenMode === CBS_EDIT_MODE,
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
        disabled={mutations.submitting || !isRecordEditable(screenMode)}
        mode={screenMode}
        auditData={shownAudit}
        showAuditSection
      />
    </CbsScreenScaffold>
  );
}
