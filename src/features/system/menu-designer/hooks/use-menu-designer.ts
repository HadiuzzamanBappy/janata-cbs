"use client";

import { useQueryClient } from "@tanstack/react-query";
import * as React from "react";
import {
  type RecordReadResult,
  readWithoutRecord,
  toastValidationIssues,
  useRecordEditor,
} from "@/components/cbs-screen";
import { toast } from "@/components/ui/toast";
import { cbs, cbsQueries } from "@/lib/cbs-client";
import { parseMenuTreeRecord, readCoreRecord, sanitizeMenuTreeRecord } from "@/lib/data-parsers";
import { isReplyDone, type MenuItem, menuTreeSaveSchema } from "@/lib/data-schemas";
import type { CbsOpenFunction } from "@/types";
import { type MenuDesignerValidationError, mapMdZodIssues } from "./md-validation";
import { useMdCatalog } from "./use-md-catalog";
import { INITIAL_MENU_TREE, useMdPersistence } from "./use-md-persistence";
import { useMdTreeOps } from "./use-md-tree-ops";

export function useMenuDesigner(tabId?: string) {
  const persistence = useMdPersistence(tabId);
  const { setRecordId, formData, setFormData, hydrate, reset } = persistence;

  const queryClient = useQueryClient();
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

  const resetToIdle = React.useCallback(() => {
    reset();
    setRawRecord(undefined);
    setValidationErrors([]);
  }, [reset]);

  /** A new tree: empty, with this ID. */
  const startNew = React.useCallback(
    (id: string) => {
      setRawRecord(undefined);
      setValidationErrors([]);
      hydrate({
        ...INITIAL_MENU_TREE,
        recordId: id,
        treeDescription: `Custom Navigation (${id})`,
      });
    },
    [hydrate],
  );

  /** One `GET` + the function of the tree; a record the parser can't read is a failed read. */
  const read = React.useCallback(
    async (id: string, recordFunction: CbsOpenFunction): Promise<RecordReadResult> => {
      try {
        const json = await cbs.send<unknown>(cbs.menuTree.get(id, { recordFunction }), {
          silent: true,
        });
        if (!isReplyDone(json) || !json.data) return readWithoutRecord(json);
        const res = parseMenuTreeRecord(readCoreRecord(json.data)?.record);
        if (!res.success) return { result: "failed", message: `Tree ${id} could not be read.` };
        setRecordId(id);
        setRawRecord(json.data);
        hydrate(res.data);
        setValidationErrors([]);
        return { result: "found" };
      } catch {
        return { result: "failed" }; // the transport already notified the user
      }
    },
    [hydrate, setRecordId],
  );

  /** One check for Validate and Save, against the save rules. */
  const checkTree = React.useCallback((): boolean => {
    const result = menuTreeSaveSchema.safeParse(formData);
    const issues = result.success ? [] : mapMdZodIssues(result.error.issues);
    setValidationErrors(issues);
    if (issues.length > 0) toastValidationIssues(issues.length);
    return issues.length === 0;
  }, [formData]);

  const handleValidate = React.useCallback(() => {
    if (!checkTree()) return;
    toast.add({
      title: "Hierarchy Validated",
      description: "Structure, labels, and command bindings verified clean.",
      type: "success",
    });
  }, [checkTree]);

  // The sidebar refetches its menu
  const onSuccess = React.useCallback(
    () => void queryClient.invalidateQueries({ queryKey: cbsQueries.menuTree.active().queryKey }),
    [queryClient],
  );

  const editor = useRecordEditor({
    title: "MENU.TREE",
    payloads: cbs.menuTree,
    persistence,
    read,
    startNew,
    resetToIdle,
    validate: checkTree,
    toStored: sanitizeMenuTreeRecord,
    onSuccess,
  });

  return {
    ...persistence,
    ...editor,
    rawRecord,
    catalogItems,
    catalogLoading,
    treeOps,
    handleValidate,
    validationErrors,
    resetToIdle,
  };
}
