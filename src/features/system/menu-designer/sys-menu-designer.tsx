"use client";

import { FileCode, FileText, Network } from "lucide-react";
import * as React from "react";
import { CbsScreenScaffold } from "@/components/cbs-screen";
import { isRecordEditable, resolveRecordStatus } from "@/lib/cbs-access";
import type { CbsScreenTab, CbsScreenProps as ScreenProps } from "@/lib/cbs-screen";
import { readAuditStamp } from "@/lib/data-parsers";
import { CBS_EDIT_MODE, CbsControlTable, CbsRecordFunction } from "@/types";
import { MdCanvasTab } from "./components/md-canvas-tab";
import { MdGeneralTab } from "./components/md-general-tab";
import { MdJsonTab } from "./components/md-json-tab";
import { useMenuDesigner } from "./hooks/use-menu-designer";

type MenuDesignerTabKey = "general" | "canvas" | "json";

export function SysMenuDesigner({ tabId }: ScreenProps) {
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
    loading,
    submitting,
    catalogItems,
    catalogLoading,
    treeOps,
    openRecord,
    handleCreateNew,
    handleValidate,
    handleSubmit,
    handleHold,
    handleVerify,
    handleAuthorize,
    handleDelete,
    handleReverse,
    validationErrors,
    resetToIdle,
    isDirty,
  } = useMenuDesigner(tabId);

  const [activeTab, setActiveTab] = React.useState<MenuDesignerTabKey>("general");
  const isReadOnly = !isRecordEditable(mode);

  // The record's audit stamp as the core sent it; its status is the core's, or NEW for a new record
  const audit = React.useMemo(() => readAuditStamp(formData.auditData), [formData.auditData]);
  const auditStatus = resolveRecordStatus(audit, recordOrigin);

  const tabs: CbsScreenTab<MenuDesignerTabKey>[] = React.useMemo(
    () => [
      {
        id: "general",
        label: "General",
        icon: <FileText className="size-3 text-muted-foreground" />,
        content: (
          <MdGeneralTab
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
        id: "canvas",
        label: "Hierarchy Canvas",
        icon: <Network className="size-3 text-muted-foreground" />,
        content: (
          <MdCanvasTab
            nodes={formData.menuTree}
            formData={formData}
            setFormData={setFormData}
            catalogItems={catalogItems}
            catalogLoading={catalogLoading}
            collapsedNodeIds={treeOps.collapsedNodeIds}
            onToggleCollapse={treeOps.toggleCollapse}
            onExpandAll={treeOps.expandAll}
            onCollapseAll={treeOps.collapseAll}
            onUpdateNode={treeOps.updateNode}
            onDeleteNode={treeOps.deleteNode}
            onUngroupNode={treeOps.ungroupNode}
            onIndentNode={treeOps.indentNode}
            onOutdentNode={treeOps.outdentNode}
            onMoveOrder={treeOps.moveNodeOrder}
            onMoveNode={treeOps.moveNode}
            onDropCatalogItem={treeOps.addCatalogItem}
            isReadOnly={isReadOnly}
          />
        ),
      },
      {
        id: "json",
        label: "JSON Output",
        icon: <FileCode className="size-3 text-muted-foreground" />,
        content: <MdJsonTab formData={formData} baseline={baseline} raw={rawRecord} />,
      },
    ],
    [
      formData,
      baseline,
      rawRecord,
      isReadOnly,
      setFormData,
      catalogItems,
      catalogLoading,
      treeOps,
      validationErrors,
      audit,
      auditStatus,
    ],
  );

  return (
    <CbsScreenScaffold<MenuDesignerTabKey>
      title="Menu Designer"
      commandCode={CbsControlTable.MENU_TREE}
      recordId={recordId || formData.recordId}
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
      variant="system"
      tabs={tabs}
      activeTab={activeTab}
      onActiveTabChange={setActiveTab}
      validationErrors={validationErrors}
    />
  );
}
