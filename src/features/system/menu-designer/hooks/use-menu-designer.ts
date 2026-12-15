"use client";

import * as React from "react";
import { type RecordReadResult, useRecordOpener } from "@/components/cbs-screen";
import { toast } from "@/components/ui/toast";
import { cbs } from "@/lib/cbs-client";
import { reopenFunction } from "@/lib/cbs-record";
import { parseMenuTreeRecord } from "@/lib/data-parsers";
import {
  isApiNotFound,
  isApiSuccess,
  type MenuItem,
  menuTreeRecordSchema,
} from "@/lib/data-schemas";
import { CBS_EDIT_MODE, CBS_RECORD_ORIGIN, type CbsOpenFunction, CbsRecordFunction } from "@/types";
import {
  type MenuDesignerValidationError,
  mapMdZodIssues,
  validateMenuTreeDomain,
} from "./md-validation";
import { useMdActions } from "./use-md-actions";
import { useMdCatalog } from "./use-md-catalog";
import { INITIAL_MENU_TREE, useMdPersistence } from "./use-md-persistence";
import { useMdTreeOps } from "./use-md-tree-ops";

export function useMenuDesigner(tabId?: string) {
  const {
    recordId,
    setRecordId,
    mode,
    setMode,
    recordOrigin,
    setRecordOrigin,
    openFunction,
    setOpenFunction,
    formData,
    setFormData,
    baseline,
    resolvedInitialId,
    resolvedInitialMode,
    hydrate,
    reset,
    isDirty,
    dirtyKeys,
  } = useMdPersistence(tabId);

  const [loading, setLoading] = React.useState(false);
  const [rawRecord, setRawRecord] = React.useState<unknown>(undefined);
  const [validationErrors, setValidationErrors] = React.useState<MenuDesignerValidationError[]>([]);

  const { catalogItems, catalogLoading } = useMdCatalog();

  const setTreeNodes = React.useCallback(
    (updater: (prev: MenuItem[]) => MenuItem[]) => {
      setFormData((prev) => ({
        ...prev,
        menuTree: updater(prev.menuTree),
      }));
    },
    [setFormData],
  );

  const treeOps = useMdTreeOps(formData.menuTree, setTreeNodes);

  /** An empty tree with this ID: the start of a new record. */
  const startNewTree = React.useCallback(
    (nextId: string) => {
      setRawRecord(undefined);
      setRecordId(nextId);
      setValidationErrors([]);
      hydrate({
        ...INITIAL_MENU_TREE,
        recordId: nextId,
        treeDescription: `Custom Navigation (${nextId})`,
      });
    },
    [hydrate, setRecordId],
  );

  /** No such tree: back to IDLE, keeping the ID in the search box. */
  const idleWithId = React.useCallback(
    (id: string) => {
      reset();
      setRawRecord(undefined);
      setRecordId(id);
    },
    [reset, setRecordId],
  );

  /** One `GET` + the function of the tree; a record the parser can't read is a failed read. */
  const readTree = React.useCallback(
    async (id: string, recordFunction: CbsOpenFunction): Promise<RecordReadResult> => {
      try {
        const json = await cbs.send<unknown>(cbs.menuTree.get(id, { recordFunction }), {
          silent: true,
        });
        if (isApiSuccess(json) && json.data) {
          const res = parseMenuTreeRecord(json.data);
          if (!res.success) return { result: "failed", message: `Tree ${id} could not be read.` };
          setRawRecord(json.data);
          hydrate(res.data);
          setRecordId(id);
          setValidationErrors([]);
          return { result: "found" };
        }
        const missing = isApiSuccess(json) || isApiNotFound(json);
        return { result: missing ? "missing" : "failed", message: json.message };
      } catch {
        return { result: "failed" }; // the transport already notified the user
      }
    },
    [hydrate, setRecordId],
  );

  const openTree = useRecordOpener({
    title: "MENU.TREE",
    read: readTree,
    setOrigin: setRecordOrigin,
    setMode,
    setOpenFunction,
    startNew: startNewTree,
    onAbsent: idleWithId,
  });

  const fetchTreeRecord = React.useCallback(
    async (idToFetch: string, recordFunction: CbsOpenFunction) => {
      const id = idToFetch.trim().toUpperCase();
      if (!id) return;
      setLoading(true);
      try {
        await openTree(id, recordFunction);
      } finally {
        setLoading(false);
      }
    },
    [openTree],
  );

  const reloadTree = React.useCallback(
    async (id: string, recordFunction: CbsOpenFunction) =>
      (await readTree(id, recordFunction)).result !== "missing",
    [readTree],
  );

  // Opened with a tree: read it once. A new tree with unsaved edits keeps its draft.
  const hasLoadedInitialRef = React.useRef(false);
  React.useEffect(() => {
    if (hasLoadedInitialRef.current || !resolvedInitialId) return;
    hasLoadedInitialRef.current = true;
    if (recordOrigin === CBS_RECORD_ORIGIN.NEW && isDirty) return;
    fetchTreeRecord(resolvedInitialId, reopenFunction(openFunction, resolvedInitialMode));
  }, [
    resolvedInitialId,
    resolvedInitialMode,
    openFunction,
    fetchTreeRecord,
    recordOrigin,
    isDirty,
  ]);

  const handleValidate = React.useCallback((): boolean => {
    const result = menuTreeRecordSchema.safeParse(formData);
    const zodIssues = !result.success ? mapMdZodIssues(result.error.issues) : [];
    const domainIssues = validateMenuTreeDomain(formData.menuTree || []);
    const allIssues = [...zodIssues, ...domainIssues];

    if (allIssues.length > 0) {
      setValidationErrors(allIssues);
      toast.add({
        title: "Validation Failed",
        description: `${allIssues.length} issue(s) detected in the hierarchy specification.`,
        type: "warning",
      });
      return false;
    }
    setValidationErrors([]);
    toast.add({
      title: "Hierarchy Validated",
      description: "Structure, labels, and command bindings verified clean.",
      type: "success",
    });
    return true;
  }, [formData]);

  const resetToIdle = React.useCallback(() => {
    reset();
    setRawRecord(undefined);
    setValidationErrors([]);
  }, [reset]);

  const { submitting, handleSubmit, handleAuthorize } = useMdActions({
    formData,
    recordId,
    recordOrigin,
    setRecordOrigin,
    setMode,
    setOpenFunction,
    handleValidate,
    reloadTree,
    resetToIdle,
  });

  /** A new tree with the ID the core gave (`GET` + `ID`): origin `new`, EDIT. */
  const handleCreateNew = React.useCallback(
    (newId?: string) => {
      const nextId = (newId || "").trim().toUpperCase();
      if (!nextId) return;
      startNewTree(nextId);
      setRecordOrigin(CBS_RECORD_ORIGIN.NEW);
      setOpenFunction(CbsRecordFunction.INPUT);
      setMode(CBS_EDIT_MODE);
    },
    [startNewTree, setRecordOrigin, setOpenFunction, setMode],
  );

  return {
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
    isDirty,
    dirtyKeys,
    catalogItems,
    catalogLoading,
    treeOps,
    fetchTreeRecord,
    handleCreateNew,
    handleValidate,
    handleSubmit,
    handleAuthorize,
    validationErrors,
    resetToIdle,
  };
}
