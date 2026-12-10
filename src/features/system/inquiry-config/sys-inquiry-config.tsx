"use client";

import { Code, Columns, Eye, FileText, Filter, MousePointerClick } from "lucide-react";
import * as React from "react";
import { CbsScreenScaffold } from "@/components/cbs-screen";
import { isRecordEditable } from "@/lib/cbs-access";
import type { CbsScreenProps, CbsScreenTab } from "@/lib/cbs-screen";
import { CBS_EDIT_MODE, CbsControlTable, CbsRecordFunction } from "@/types";
import { IcActionsTab } from "./components/ic-actions-tab";
import { IcColumnsTab } from "./components/ic-columns-tab";
import { IcFilterTab } from "./components/ic-filter-tab";
import { IcGeneralTab } from "./components/ic-general-tab";
import { IcJsonTab } from "./components/ic-json-tab";
import { IcPreviewTab } from "./components/ic-preview-tab";
import { useInquiryConfig } from "./hooks/use-inquiry-config";

type InquiryConfigTabKey = "general" | "filters" | "columns" | "actions" | "preview" | "json";

export function SysInquiryConfig({ tabId }: CbsScreenProps) {
  const {
    recordId,
    setRecordId,
    mode,
    recordOrigin,
    formData,
    setFormData,
    baseline,
    isDirty,
    loading,
    submitting,
    rawRecord,
    validationErrors,
    resetToIdle,
    handleCreateNew,
    loadRecord,
    handleValidate,
    handleSubmit,
    handleHold,
    handleDelete,
    handleAuthorize,
    handleReverse,
    filterOps,
    columnOps,
    actionOps,
  } = useInquiryConfig(tabId);

  const [activeTab, setActiveTab] = React.useState<InquiryConfigTabKey>("general");
  const isReadOnly = !isRecordEditable(mode);

  const tabs: CbsScreenTab<InquiryConfigTabKey>[] = React.useMemo(
    () => [
      {
        id: "general",
        label: "General",
        icon: <FileText className="size-3 text-muted-foreground" />,
        badgeCount: validationErrors.filter((e) => e.tab === "general").length || undefined,
        content: (
          <IcGeneralTab
            formData={formData}
            setFormData={setFormData}
            isReadOnly={isReadOnly}
            validationErrors={validationErrors}
          />
        ),
      },
      {
        id: "filters",
        label: "Filters",
        icon: <Filter className="size-3 text-muted-foreground" />,
        badgeCount: validationErrors.filter((e) => e.tab === "filters").length || undefined,
        content: (
          <IcFilterTab
            filters={formData.INQSelectField || []}
            targetModel={formData.INQInfo?.controllerName}
            onAddFilter={filterOps.addFilter}
            onUpdateFilter={filterOps.updateFilter}
            onRemoveFilter={filterOps.removeFilter}
            onReorderFilters={filterOps.reorderFilters}
            disabled={isReadOnly}
            validationErrors={validationErrors}
          />
        ),
      },
      {
        id: "columns",
        label: "Columns",
        icon: <Columns className="size-3 text-muted-foreground" />,
        badgeCount: validationErrors.filter((e) => e.tab === "columns").length || undefined,
        content: (
          <IcColumnsTab
            columns={formData.INQDef || []}
            targetModel={formData.INQInfo?.controllerName}
            onAddColumn={columnOps.addColumn}
            onUpdateColumn={columnOps.updateColumn}
            onRemoveColumn={columnOps.removeColumn}
            onReorderColumns={columnOps.reorderColumns}
            disabled={isReadOnly}
            validationErrors={validationErrors}
          />
        ),
      },
      {
        id: "actions",
        label: "Row Actions",
        icon: <MousePointerClick className="size-3 text-muted-foreground" />,
        badgeCount: validationErrors.filter((e) => e.tab === "actions").length || undefined,
        content: (
          <IcActionsTab
            actions={formData.INQCmds || []}
            targetModel={formData.INQInfo?.controllerName}
            onAddAction={actionOps.addAction}
            onUpdateAction={actionOps.updateAction}
            onRemoveAction={actionOps.removeAction}
            onReorderActions={actionOps.reorderActions}
            disabled={isReadOnly}
            validationErrors={validationErrors}
          />
        ),
      },
      {
        id: "preview",
        label: "Live Preview",
        icon: <Eye className="size-3 text-muted-foreground" />,
        content: <IcPreviewTab inquiryId={recordId} formData={formData} isDirty={isDirty} />,
      },
      {
        id: "json",
        label: "JSON Output",
        icon: <Code className="size-3 text-muted-foreground" />,
        content: <IcJsonTab formData={formData} baseline={baseline} raw={rawRecord} />,
      },
    ],
    [
      recordId,
      isDirty,
      formData,
      baseline,
      rawRecord,
      isReadOnly,
      setFormData,
      filterOps,
      columnOps,
      actionOps,
      validationErrors,
    ],
  );

  return (
    <CbsScreenScaffold<InquiryConfigTabKey>
      title="Inquiry Designer"
      commandCode={CbsControlTable.INQUIRY_CONFIG}
      recordId={recordId || formData.INQInfo?.controllerName}
      mode={mode}
      recordOrigin={recordOrigin}
      isDirty={isDirty}
      auditContext={formData.auditData}
      onRecordIdChange={(newId: string) => setRecordId(newId.toUpperCase())}
      onRecordSearch={(searchedId: string) => loadRecord(searchedId, CbsRecordFunction.INSERT)}
      onCreateNew={handleCreateNew}
      onReturnToSearch={resetToIdle}
      onReset={
        mode === CBS_EDIT_MODE && recordId
          ? () => loadRecord(recordId, CbsRecordFunction.INSERT)
          : undefined
      }
      onAmend={() => recordId && loadRecord(recordId, CbsRecordFunction.INSERT)}
      onView={() => recordId && loadRecord(recordId, CbsRecordFunction.SEE)}
      onEdit={() => recordId && loadRecord(recordId, CbsRecordFunction.INSERT)}
      onValidate={handleValidate}
      onSubmit={handleSubmit}
      onHold={handleHold}
      onDelete={handleDelete}
      onAuthorize={handleAuthorize}
      onReverse={handleReverse}
      submitting={submitting || loading}
      availableItems={[]}
      variant="system"
      tabs={tabs}
      activeTab={activeTab}
      onActiveTabChange={setActiveTab}
      validationErrors={validationErrors}
    />
  );
}
