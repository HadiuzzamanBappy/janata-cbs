import { createJSONStorage, persist } from "zustand/middleware";
import { createStore } from "zustand/vanilla";
import { clientConfig } from "@/lib/core-config";
import { generateClientToken } from "@/lib/core-utils";
import type { InquiryTabState } from "@/lib/data-schemas";
import {
  CBS_IDLE_MODE,
  type CbsOpenFunction,
  type CbsRecordOrigin,
  type CbsScreenMode,
} from "@/types";

export interface WorkbenchTab {
  id: string; // Unique instance ID for every tab opened
  screenId?: string; // Base screen or command ID
  menuNodeId?: string; // Source menu node ID for exact sidebar navigation highlighting
  title: string; // Clean screen title without count string
  instanceNumber: number; // 1-based count number: 1, 2, 3...
  icon?: string;
  componentName: string;
  props?: Record<string, unknown>;
  formData?: Record<string, unknown>; // Draft form input values typed by user
  baseline?: Record<string, unknown>; // Baseline snapshot for clean dirty evaluation
  isDirty?: boolean; // True only when the user has actually edited/typed changes
  screenMode?: CbsScreenMode;
  /** Where the open record came from (`new` or `loaded`), kept across tab switches and docking */
  recordOrigin?: CbsRecordOrigin | null;
  /** The function the open record was read with (`GET` + it), reused by every re-read */
  openFunction?: CbsOpenFunction | null;
  searchRecordId?: string;
  inquiryState?: InquiryTabState;
}

export interface WorkbenchState {
  tabs: WorkbenchTab[];
  activeTabId: string | null;
  addTab: (
    tab: Omit<WorkbenchTab, "id" | "instanceNumber"> & {
      id?: string;
      instanceNumber?: number;
    },
  ) => void;
  removeTab: (id: string) => void;
  setActiveTab: (id: string) => void;
  closeAllTabs: () => void;
  closeOthers: (id: string) => void;
  closeToRight: (id: string) => void;
  duplicateTab: (id: string) => void;
  updateFormData: (tabId: string, data: Record<string, unknown>) => void;
  setTabDirty: (tabId: string, isDirty: boolean) => void;
  updateTabState: (tabId: string, patch: Partial<WorkbenchTab>) => void;
  /** Merges into the tab's inquiry state from the store's current value (never a stale copy). */
  updateInquiryState: (tabId: string, patch: InquiryTabState) => void;
  reorderTabs: (sourceIndex: number, destinationIndex: number) => void;
}

export type WorkbenchStore = ReturnType<typeof createWorkbenchStore>;

export const createWorkbenchStore = () => {
  return createStore<WorkbenchState>()(
    persist(
      (set) => ({
        tabs: [],
        activeTabId: null,
        addTab: (tab) =>
          set((state) => {
            // Guard against memory leaks by capping maximum open tabs to 15
            if (state.tabs.length >= clientConfig.workbench.maxOpenTabs && !tab.id) {
              return state;
            }

            // Deduplication: If a tab with this explicit ID already exists, update and activate it
            if (tab.id) {
              const existingIndex = state.tabs.findIndex((t) => t.id === tab.id);
              if (existingIndex !== -1) {
                const updatedTabs = [...state.tabs];
                updatedTabs[existingIndex] = {
                  ...updatedTabs[existingIndex],
                  ...tab,
                  instanceNumber: updatedTabs[existingIndex].instanceNumber,
                };
                return {
                  tabs: updatedTabs,
                  activeTabId: tab.id,
                };
              }
            }

            const baseId = tab.screenId || tab.id || "screen";
            const cleanTitle = tab.title.replace(/\s*\(\d+\)$/, "").replace(/\s*#\d+$/, "");

            const sameScreenCount = state.tabs.filter(
              (t) => (t.screenId || t.id) === baseId || t.title === cleanTitle,
            ).length;

            const instanceNumber = sameScreenCount + 1;
            const uniqueInstanceId =
              tab.id && !state.tabs.some((t) => t.id === tab.id)
                ? tab.id
                : generateClientToken(baseId);

            const newTab: WorkbenchTab = {
              ...tab,
              id: uniqueInstanceId,
              screenId: baseId,
              title: cleanTitle,
              instanceNumber: tab.instanceNumber ?? instanceNumber,
            };

            return {
              tabs: [...state.tabs, newTab],
              activeTabId: uniqueInstanceId,
            };
          }),
        removeTab: (id) =>
          set((state) => {
            const newTabs = state.tabs.filter((t) => t.id !== id);
            const newActive =
              state.activeTabId === id
                ? (newTabs[newTabs.length - 1]?.id ?? null)
                : state.activeTabId;
            return { tabs: newTabs, activeTabId: newActive };
          }),
        setActiveTab: (id) => set({ activeTabId: id }),
        closeAllTabs: () => set({ tabs: [], activeTabId: null }),
        closeOthers: (id) =>
          set((state) => ({
            tabs: state.tabs.filter((t) => t.id === id),
            activeTabId: id,
          })),
        closeToRight: (id) =>
          set((state) => {
            const idx = state.tabs.findIndex((t) => t.id === id);
            const newTabs = idx === -1 ? state.tabs : state.tabs.slice(0, idx + 1);
            const stillActive = newTabs.some((t) => t.id === state.activeTabId);
            return {
              tabs: newTabs,
              activeTabId: stillActive
                ? state.activeTabId
                : (newTabs[newTabs.length - 1]?.id ?? null),
            };
          }),
        duplicateTab: (id) =>
          set((state) => {
            const source = state.tabs.find((t) => t.id === id);
            if (!source) return state;
            const baseId = source.screenId || source.id;
            const cleanTitle = source.title.replace(/\s*\(\d+\)$/, "").replace(/\s*#\d+$/, "");
            const sameScreenCount = state.tabs.filter(
              (t) => (t.screenId || t.id) === baseId || t.title === cleanTitle,
            ).length;
            const uniqueInstanceId = generateClientToken(baseId);
            const newTab: WorkbenchTab = {
              ...source,
              id: uniqueInstanceId,
              instanceNumber: sameScreenCount + 1,
              screenMode: CBS_IDLE_MODE, // fresh start — return to clean IDLE mode
              recordOrigin: null, // fresh start — no record open
              openFunction: null,
              searchRecordId: undefined, // fresh start — clear loaded record ID
              formData: undefined, // fresh start — clear draft input values
              baseline: undefined, // fresh start — clear baseline snapshot
              isDirty: false,
              inquiryState: undefined, // fresh start for inquiries
            };
            const insertIndex = state.tabs.findIndex((t) => t.id === id) + 1;
            const newTabs = [
              ...state.tabs.slice(0, insertIndex),
              newTab,
              ...state.tabs.slice(insertIndex),
            ];
            return { tabs: newTabs, activeTabId: uniqueInstanceId };
          }),
        updateFormData: (tabId, data) =>
          set((state) => ({
            tabs: state.tabs.map((tab) =>
              tab.id === tabId ? { ...tab, formData: { ...tab.formData, ...data } } : tab,
            ),
          })),
        setTabDirty: (tabId, isDirty) =>
          set((state) => ({
            tabs: state.tabs.map((tab) => (tab.id === tabId ? { ...tab, isDirty } : tab)),
          })),
        updateTabState: (tabId, patch) =>
          set((state) => ({
            tabs: state.tabs.map((tab) => (tab.id === tabId ? { ...tab, ...patch } : tab)),
          })),
        updateInquiryState: (tabId, patch) =>
          set((state) => ({
            tabs: state.tabs.map((tab) =>
              tab.id === tabId ? { ...tab, inquiryState: { ...tab.inquiryState, ...patch } } : tab,
            ),
          })),
        reorderTabs: (sourceIndex, destinationIndex) =>
          set((state) => {
            if (
              sourceIndex < 0 ||
              sourceIndex >= state.tabs.length ||
              destinationIndex < 0 ||
              destinationIndex >= state.tabs.length ||
              sourceIndex === destinationIndex
            ) {
              return state;
            }
            const nextTabs = [...state.tabs];
            const [moved] = nextTabs.splice(sourceIndex, 1);
            nextTabs.splice(destinationIndex, 0, moved);
            return { tabs: nextTabs };
          }),
      }),

      {
        name: clientConfig.storage.session.workbenchTabs,
        storage: createJSONStorage(() => sessionStorage),
        partialize: (state) =>
          ({
            tabs: state.tabs,
            activeTabId: state.activeTabId,
          }) as WorkbenchState,
      },
    ),
  );
};
