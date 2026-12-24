/**
 * Universal Dual-Layer Persistence Hook for CBS Screens & Workbench Tabs.
 * Manages form state, baseline snapshots, dirty tracking via delta engine, and 400ms tab sync.
 */
"use client";

import * as React from "react";
import { evaluateDirty } from "@/lib/cbs-record";
import type { CbsPersistenceOptions } from "@/lib/cbs-screen";
import {
  resolveInitialBaseline,
  resolveInitialFormData,
  resolveInitialRecordId,
  resolveInitialScreenMode,
} from "@/lib/cbs-screen";
import { useWorkbenchStore, useWorkbenchStoreApi } from "@/store";
import {
  CBS_IDLE_MODE,
  type CbsOpenFunction,
  type CbsRecordOrigin,
  type CbsScreenMode,
} from "@/types";

/** The default ignored keys: one shared array, so the memoized dirty check holds between renders. */
const NO_IGNORED_KEYS: readonly string[] = [];

export interface UseCbsPersistenceReturn<TRecord> {
  // Identity & Mode
  recordId: string;
  setRecordId: (id: string) => void;
  mode: CbsScreenMode;
  setMode: (mode: CbsScreenMode) => void;
  /** Where the open record came from; `null` with no record (reset clears it) */
  recordOrigin: CbsRecordOrigin | null;
  setRecordOrigin: (origin: CbsRecordOrigin | null) => void;
  /** The function the open record was read with; `null` with no record (reset clears it) */
  openFunction: CbsOpenFunction | null;
  setOpenFunction: (fn: CbsOpenFunction | null) => void;

  // Form State & Mutators
  formData: TRecord;
  setFormData: React.Dispatch<React.SetStateAction<TRecord>>;
  hydrate: (record: TRecord) => void;
  reset: () => void;

  // Baseline Snapshot
  baseline: TRecord;

  // Delta Engine Dirty State
  isDirty: boolean;
  dirtyKeys: string[];

  // Mount Conditions
  resolvedInitialId: string;
  resolvedInitialMode: CbsScreenMode;
}

export function useCbsPersistence<TRecord extends Record<string, unknown>>({
  initialId,
  tabId,
  initialData,
  schema,
  fallbackMode = CBS_IDLE_MODE,
  ignoredKeys = NO_IGNORED_KEYS,
}: CbsPersistenceOptions<TRecord>): UseCbsPersistenceReturn<TRecord> {
  const updateTabState = useWorkbenchStore((s) => s.updateTabState);
  // The tab only seeds the initial state below, so it is read once, at mount. Subscribing would
  // re-render the screen on every workbench change, its own debounced tab sync included.
  const workbenchStore = useWorkbenchStoreApi();
  const [currentTab] = React.useState(() =>
    workbenchStore.getState().tabs.find((t) => t.id === tabId),
  );

  // ---------------------------------------------------------------------------
  // 1. Initial State Resolution (Mount-time resolution)
  // ---------------------------------------------------------------------------
  const initialIdRef = React.useRef<string | null>(null);
  if (initialIdRef.current === null) {
    initialIdRef.current = resolveInitialRecordId(initialId, currentTab?.searchRecordId);
  }
  const resolvedInitialId = initialIdRef.current;

  const initialModeRef = React.useRef<CbsScreenMode | null>(null);
  if (initialModeRef.current === null) {
    initialModeRef.current = resolveInitialScreenMode(
      currentTab?.screenMode,
      resolvedInitialId,
      fallbackMode,
    );
  }
  const resolvedInitialMode = initialModeRef.current;

  // ---------------------------------------------------------------------------
  // 2. Active Screen State & Baseline Snapshot
  // ---------------------------------------------------------------------------
  const [recordId, setRecordIdState] = React.useState<string>(resolvedInitialId);
  const [mode, setModeState] = React.useState<CbsScreenMode>(resolvedInitialMode);
  const [recordOrigin, setRecordOriginState] = React.useState<CbsRecordOrigin | null>(
    currentTab?.recordOrigin ?? null,
  );
  const [openFunction, setOpenFunctionState] = React.useState<CbsOpenFunction | null>(
    currentTab?.openFunction ?? null,
  );

  // Tier 1: Fast local state for instant keystroke response
  const [formData, setFormData] = React.useState<TRecord>(() =>
    resolveInitialFormData(currentTab?.formData, schema, initialData),
  );

  // Baseline snapshot for deterministic dirty comparison
  const baselineRef = React.useRef<TRecord>(
    resolveInitialBaseline(
      currentTab?.baseline as TRecord | undefined,
      currentTab?.recordOrigin,
      currentTab?.formData as TRecord | undefined,
      initialData,
    ),
  );

  // Unsaved draft carried in by a remount, pop-out or dock. The first hydrate (the
  // mount-time record fetch) must refresh only the baseline, never overwrite the draft.
  const pendingDraftRef = React.useRef<boolean>(
    Boolean(currentTab?.isDirty && currentTab.formData && resolvedInitialId),
  );

  // ---------------------------------------------------------------------------
  // 3. Dirty Evaluation (Delta Engine)
  // ---------------------------------------------------------------------------
  const delta = React.useMemo(() => {
    return evaluateDirty(baselineRef.current, formData, ignoredKeys as string[]);
  }, [formData, ignoredKeys]);

  const isDirty = delta.isDirty;
  const dirtyKeys = delta.dirtyKeys as string[];

  // ---------------------------------------------------------------------------
  // 4. Tab State Synchronizers
  // ---------------------------------------------------------------------------
  const setRecordId = React.useCallback(
    (id: string) => {
      if (id.trim().toUpperCase() !== resolvedInitialId.trim().toUpperCase()) {
        pendingDraftRef.current = false;
      }
      setRecordIdState(id);
      if (tabId) updateTabState(tabId, { searchRecordId: id });
    },
    [resolvedInitialId, tabId, updateTabState],
  );

  const setMode = React.useCallback(
    (nextMode: CbsScreenMode) => {
      setModeState(nextMode);
      if (tabId) updateTabState(tabId, { screenMode: nextMode });
    },
    [tabId, updateTabState],
  );

  const setRecordOrigin = React.useCallback(
    (origin: CbsRecordOrigin | null) => {
      // The record was opened or saved: from here every read is shown. A carried-in new entry has no
      // first read, so without this the re-read after its Commit would keep the draft on screen.
      pendingDraftRef.current = false;
      setRecordOriginState(origin);
      if (tabId) updateTabState(tabId, { recordOrigin: origin });
    },
    [tabId, updateTabState],
  );

  const setOpenFunction = React.useCallback(
    (fn: CbsOpenFunction | null) => {
      setOpenFunctionState(fn);
      if (tabId) updateTabState(tabId, { openFunction: fn });
    },
    [tabId, updateTabState],
  );

  // ---------------------------------------------------------------------------
  // 5. Canonical CBS Lifecycle Mutators
  // ---------------------------------------------------------------------------
  const hydrate = React.useCallback(
    (record: TRecord) => {
      baselineRef.current = structuredClone(record);
      if (pendingDraftRef.current) {
        pendingDraftRef.current = false;
        setFormData((draft) => ({ ...draft })); // re-evaluate dirty against the fresh baseline
        if (tabId) updateTabState(tabId, { baseline: record });
        return;
      }
      setFormData(record);
      if (tabId) {
        updateTabState(tabId, {
          formData: record,
          baseline: record,
          isDirty: false,
        });
      }
    },
    [tabId, updateTabState],
  );

  const reset = React.useCallback(() => {
    pendingDraftRef.current = false;
    setModeState(CBS_IDLE_MODE);
    setRecordOriginState(null);
    setOpenFunctionState(null);
    setRecordIdState("");
    setFormData(initialData);
    baselineRef.current = structuredClone(initialData);
    if (tabId) {
      updateTabState(tabId, {
        searchRecordId: "",
        screenMode: CBS_IDLE_MODE,
        recordOrigin: null,
        openFunction: null,
        formData: initialData,
        baseline: initialData,
        isDirty: false,
      });
    }
  }, [initialData, tabId, updateTabState]);

  // ---------------------------------------------------------------------------
  // 6. Tier 2: Debounced (400ms) Global Tab Store Sync (Pillar 5)
  // ---------------------------------------------------------------------------
  const isHydratedOrReset = React.useRef(true);
  React.useEffect(() => {
    if (isHydratedOrReset.current) {
      isHydratedOrReset.current = false;
      return;
    }

    if (!tabId) return;

    const timer = setTimeout(() => {
      updateTabState(tabId, { formData, isDirty });
    }, 400);

    return () => clearTimeout(timer);
  }, [formData, isDirty, tabId, updateTabState]);

  return {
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
    hydrate,
    reset,
    baseline: baselineRef.current,
    isDirty,
    dirtyKeys,
    resolvedInitialId,
    resolvedInitialMode,
  };
}
