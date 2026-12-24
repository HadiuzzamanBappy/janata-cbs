/**
 * @fileoverview Main Form Configuration Screen (FORM.CONFIG).
 * Provides a 5-tab workbench: General Metadata, Visual Form Designer, Routines,
 * Live Runtime Preview, and Wire JSON Inspection.
 *
 * @module features/system/form-config/sys-form-config
 */

"use client";

import { Code, Eye, FileText, Palette, Zap } from "lucide-react";
import * as React from "react";
import { CbsScreenScaffold } from "@/components/cbs-screen";
import { isRecordEditable, resolveRecordStatus } from "@/lib/cbs-access";
import { type CbsScreenProps, type CbsScreenTab, createCopyPasteActions } from "@/lib/cbs-screen";
import { readAuditStamp } from "@/lib/data-parsers";
import { DEFAULT_FORM_DENSITY, DEFAULT_FORM_LAYOUT } from "@/lib/data-schemas";
import { CBS_EDIT_MODE, CbsControlTable, CbsRecordFunction } from "@/types";
import { FcDesignerTab } from "./components/fc-designer-tab";
import { FcGeneralTab } from "./components/fc-general-tab";
import { FcJsonTab } from "./components/fc-json-tab";
import { FcPreviewTab } from "./components/fc-preview-tab";
import { FcRoutineTab } from "./components/fc-routine-tab";
import type { FormConfigTabKey } from "./hooks/fc-validation";
import { useFormConfig } from "./hooks/use-form-config";

export function SysFormConfig({ tabId }: CbsScreenProps) {
  const {
    recordId,
    setRecordId,
    mode,
    recordOrigin,
    openFunction,
    formData,
    baseline,
    setFormData,
    isDirty,
    loading,
    submitting,
    selectedSectionId,
    setSelectedSectionId,
    selectedFieldId,
    setSelectedFieldId,
    validationErrors,
    targetModelRecord,
    modelKey,
    rawRecord,
    updateFormRoot,
    addSection,
    updateSection,
    removeSection,
    ungroupSection,
    addFieldToSection,
    updateField,
    removeField,
    reorderFields,
    moveFieldAcrossSections,
    reorderSections,
    convertSectionZone,
    mergeTabGroups,
    handleValidate,
    handleSubmit,
    handleVerify,
    handleAuthorize,
    handleHold,
    handleDelete,
    handleReverse,
    resetToIdle,
    openRecord,
  } = useFormConfig(tabId);

  const [activeTab, setActiveTab] = React.useState<FormConfigTabKey>("general");
  const isReadOnly = !isRecordEditable(mode);

  // The record's audit stamp as the core sent it; its status is the core's, or NEW for a new record
  const audit = React.useMemo(() => readAuditStamp(formData.auditData), [formData.auditData]);
  const auditStatus = resolveRecordStatus(audit, recordOrigin);

  const tabs: CbsScreenTab<FormConfigTabKey>[] = React.useMemo(
    () => [
      {
        id: "general",
        label: "General",
        icon: <FileText className="size-3 text-muted-foreground" />,
        badgeCount: validationErrors.filter((e) => e.tab === "general").length || undefined,
        content: (
          <FcGeneralTab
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
        id: "formDesigner",
        label: "Form Designer",
        icon: <Palette className="size-3 text-muted-foreground" />,
        badgeCount: validationErrors.filter((e) => e.tab === "formDesigner").length || undefined,
        content: (
          <FcDesignerTab
            rootLayout={formData.frmElements?.layout ?? DEFAULT_FORM_LAYOUT}
            rootDensity={formData.frmElements?.density ?? DEFAULT_FORM_DENSITY}
            validationErrors={validationErrors}
            onUpdateFormConfig={updateFormRoot}
            modelProperties={targetModelRecord?.PROPERTIES}
            targetModel={targetModelRecord?.TABLENAME}
            sections={formData.frmElements?.sections || []}
            selectedSectionId={selectedSectionId}
            selectedFieldId={selectedFieldId}
            onSelectSection={setSelectedSectionId}
            onSelectField={setSelectedFieldId}
            onAddSection={addSection}
            onUpdateSection={updateSection}
            onRemoveSection={removeSection}
            onUngroupSection={ungroupSection}
            onAddFieldToSection={addFieldToSection}
            onUpdateField={updateField}
            onRemoveField={removeField}
            onReorderFields={reorderFields}
            onMoveFieldAcrossSections={moveFieldAcrossSections}
            onReorderSections={reorderSections}
            onConvertSectionZone={convertSectionZone}
            onMergeTabGroup={mergeTabGroups}
            disabled={isReadOnly}
          />
        ),
      },
      {
        id: "routines",
        label: "Routines",
        icon: <Zap className="size-3 text-muted-foreground" />,
        badgeCount: validationErrors.filter((e) => e.tab === "routines").length || undefined,
        content: (
          <FcRoutineTab
            formData={formData}
            setFormData={setFormData}
            isReadOnly={isReadOnly}
            validationErrors={validationErrors}
          />
        ),
      },
      {
        id: "preview",
        label: "Live Preview",
        icon: <Eye className="size-3 text-muted-foreground" />,
        content: <FcPreviewTab formData={formData} mode={mode} />,
      },
      {
        id: "json",
        label: "JSON Output",
        icon: <Code className="size-3 text-muted-foreground" />,
        content: <FcJsonTab formData={formData} baseline={baseline} raw={rawRecord} />,
      },
    ],
    [
      formData,
      baseline,
      rawRecord,
      isReadOnly,
      targetModelRecord,
      updateFormRoot,
      selectedSectionId,
      selectedFieldId,
      addSection,
      updateSection,
      removeSection,
      ungroupSection,
      addFieldToSection,
      updateField,
      removeField,
      reorderFields,
      moveFieldAcrossSections,
      reorderSections,
      convertSectionZone,
      mergeTabGroups,
      setFormData,
      setSelectedSectionId,
      setSelectedFieldId,
      validationErrors,
      mode,
      audit,
      auditStatus,
    ],
  );

  return (
    <CbsScreenScaffold<FormConfigTabKey>
      title="Form Designer"
      commandCode={CbsControlTable.FORM_CONFIG}
      recordId={recordId}
      mode={mode}
      recordOrigin={recordOrigin}
      openFunction={openFunction}
      isDirty={isDirty}
      auditContext={audit}
      onRecordIdChange={setRecordId}
      onOpen={openRecord}
      onCreateNew={(newId?: string) => newId && openRecord(newId, CbsRecordFunction.INPUT)}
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
        code: CbsControlTable.FORM_CONFIG,
        // A layout is pasted only into a form of the same model (both sides use the form ID's key)
        getValues: () => ({
          ...(formData as unknown as Record<string, unknown>),
          _sourceModel: modelKey,
        }),
        canPaste: () => !isReadOnly,
        validatePaste: (copied) => {
          const src = String(copied._sourceModel || "")
            .trim()
            .toUpperCase();
          if (src && modelKey && src !== modelKey) {
            return `Cannot paste ${src} layout into ${modelKey}.`;
          }
          return null;
        },
        onPaste: (copied) => {
          const { _sourceModel: _ignored, ...layoutData } = copied;
          setFormData((prev) => ({
            ...prev,
            ...(layoutData as Partial<typeof prev>),
            auditData: prev.auditData,
          }));
        },
      })}
      variant="system"
      tabs={tabs}
      activeTab={activeTab}
      onActiveTabChange={setActiveTab}
      validationErrors={validationErrors}
    />
  );
}
