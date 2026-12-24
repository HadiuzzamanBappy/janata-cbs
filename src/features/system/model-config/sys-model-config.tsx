/**
 * @fileoverview Main screen container for MODEL.CONFIG data dictionary workbench.
 * Houses General, Properties master-detail, Live Form Preview, and JSON wire tabs
 * on top of the unified CbsScreenScaffold architecture.
 *
 * @module features/system/model-config/sys-model-config
 */

"use client";

import { Database, Eye, FileCode, FileText } from "lucide-react";
import * as React from "react";
import { CbsScreenScaffold } from "@/components/cbs-screen";
import { isRecordEditable, resolveRecordStatus } from "@/lib/cbs-access";
import { type CbsScreenProps, type CbsScreenTab, createCopyPasteActions } from "@/lib/cbs-screen";
import { readAuditStamp } from "@/lib/data-parsers";
import { CBS_EDIT_MODE, CbsControlTable, CbsRecordFunction } from "@/types";
import { McGeneralTab } from "./components/mc-general-tab";
import { McJsonTab } from "./components/mc-json-tab";
import { McPreviewTab } from "./components/mc-preview-tab";
import { McPropertiesTab } from "./components/mc-properties-tab";
import { useModelConfig } from "./hooks/use-model-config";

type ModelConfigTabKey = "general" | "properties" | "preview" | "json";

export function SysModelConfig({ tabId }: CbsScreenProps) {
  const {
    recordId,
    setRecordId,
    mode,
    recordOrigin,
    openFunction,
    formData,
    setFormData,
    baseline,
    rawRecord,
    isDirty,
    loading,
    submitting,
    validationErrors,
    committedProperty,
    openRecord,
    handleValidate,
    handleSubmit,
    handleVerify,
    handleAuthorize,
    handleHold,
    handleDelete,
    handleReverse,
    addField,
    addSubField,
    updateField,
    removeField,
    handleCreateNew,
    resetToIdle,
  } = useModelConfig(tabId);

  const [activeTab, setActiveTab] = React.useState<ModelConfigTabKey>("general");
  const [selectedPropertySN, setSelectedPropertySN] = React.useState<string | null>(null);
  const isReadOnly = !isRecordEditable(mode);

  // The record's audit stamp as the core sent it; its status is the core's, or NEW for a new record
  const audit = React.useMemo(() => readAuditStamp(formData.auditData), [formData.auditData]);
  const auditStatus = resolveRecordStatus(audit, recordOrigin);

  const tabs: CbsScreenTab<ModelConfigTabKey>[] = React.useMemo(
    () => [
      {
        id: "general",
        label: "General",
        icon: <FileText className="size-3 text-muted-foreground" />,
        badgeCount: validationErrors.filter((e) => e.tab === "general").length || undefined,
        content: (
          <McGeneralTab
            formData={formData}
            setFormData={setFormData}
            isReadOnly={isReadOnly}
            validationErrors={validationErrors}
            audit={audit}
            auditStatus={auditStatus}
          />
        ),
      },
      {
        id: "properties",
        label: "Properties",
        icon: <Database className="size-3 text-muted-foreground" />,
        badgeCount: validationErrors.filter((e) => e.tab === "properties").length || undefined,
        content: (
          <McPropertiesTab
            properties={formData.PROPERTIES || []}
            isReadOnly={isReadOnly}
            committedProperty={committedProperty}
            selectedSN={selectedPropertySN}
            onSelectSN={setSelectedPropertySN}
            validationErrors={validationErrors}
            onAddField={addField}
            onAddSubField={addSubField}
            onUpdateField={updateField}
            onRemoveField={removeField}
          />
        ),
      },
      {
        id: "preview",
        label: "Live Preview",
        icon: <Eye className="size-3 text-muted-foreground" />,
        content: <McPreviewTab formData={formData} mode={mode} />,
      },
      {
        id: "json",
        label: "JSON Output",
        icon: <FileCode className="size-3 text-muted-foreground" />,
        content: <McJsonTab formData={formData} baseline={baseline} raw={rawRecord} />,
      },
    ],
    [
      addField,
      addSubField,
      baseline,
      rawRecord,
      formData,
      committedProperty,
      isReadOnly,
      mode,
      removeField,
      selectedPropertySN,
      setFormData,
      updateField,
      validationErrors,
      audit,
      auditStatus,
    ],
  );

  return (
    <CbsScreenScaffold<ModelConfigTabKey>
      title="Model Config"
      commandCode={CbsControlTable.MODEL_DEFINITION}
      recordId={recordId}
      mode={mode}
      recordOrigin={recordOrigin}
      openFunction={openFunction}
      isDirty={isDirty}
      auditContext={audit}
      onRecordIdChange={setRecordId}
      onOpen={openRecord}
      onCreateNew={handleCreateNew}
      onReturnToSearch={resetToIdle}
      onReset={
        mode === CBS_EDIT_MODE && recordId
          ? () => openRecord(recordId, CbsRecordFunction.INPUT)
          : undefined
      }
      onValidate={handleValidate}
      onSubmit={handleSubmit}
      onHold={handleHold}
      onDelete={handleDelete}
      onVerify={handleVerify}
      onAuthorize={handleAuthorize}
      onReverse={handleReverse}
      submitting={submitting || loading}
      availableItems={[]}
      moreActions={createCopyPasteActions({
        code: CbsControlTable.MODEL_DEFINITION,
        getValues: () => formData as unknown as Record<string, unknown>,
        canPaste: () => {
          if (!isRecordEditable(mode)) return "Switch to Edit to paste record data.";
          if ((baseline.PROPERTIES?.length ?? 0) > 0) {
            return "Cannot paste over a committed model.";
          }
          return true;
        },
        onPaste: (copied) =>
          setFormData((prev) => ({
            ...prev,
            ...(copied as Partial<typeof prev>),
            TABLENAME: prev.TABLENAME,
            auditData: prev.auditData,
          })),
      })}
      variant="system"
      tabs={tabs}
      activeTab={activeTab}
      onActiveTabChange={setActiveTab}
      validationErrors={validationErrors}
    />
  );
}
