"use client";

import { ArrowDownToLine, Lock } from "lucide-react";
import * as React from "react";
import { TooltipProvider } from "@/components/ui/tooltip";
import { CBS_RECORD_ACTION, type CbsAccessResult, type CbsRecordAction } from "@/lib/cbs-access";
import type { CbsScreenValidationError, MoreActionItem, RecordLookupItem } from "@/lib/cbs-screen";
import { CBS_SCREEN_EVENT, resolveMoreActions } from "@/lib/cbs-screen";
import { logger } from "@/lib/core-logger";
import {
  CBS_EDIT_MODE,
  CBS_IDLE_MODE,
  type CbsOpenFunction,
  type CbsRecordStatus,
  type CbsScreenMode,
  recordStatusName,
} from "@/types";
import { useCbsAuthLevel } from "../cbs-auth-level";
import { useRecordLookup } from "../hooks/use-record-lookup";
import { ActionBtn } from "./action-btn";
import { ActionMoreMenu } from "./action-more-menu";
import { CbsValidationChecklist } from "./cbs-validation-checklist";
import { RecordActions } from "./record-actions";
import { RecordLookupBar } from "./record-lookup-bar";

export interface CbsFormHeaderProps {
  title: string;
  commandCode?: string;
  recordId?: string;
  onRecordIdChange?: (id: string) => void;
  onRecordSearch?: (id: string) => void;
  onReset?: () => void;
  /** The screen's handler for each toolbar button (`RECORD_ACTIONS`) */
  actionHandlers: Partial<Record<CbsRecordAction, () => void>>;
  onCreateNew?: (newId?: string) => void;
  mode?: CbsScreenMode;
  /** The function the open record was read with, and its status: one badge each */
  openFunction?: CbsOpenFunction | null;
  /** None while no record is loaded */
  recordStatus?: CbsRecordStatus;
  submitting?: boolean;
  access: CbsAccessResult;
  moreActions?: MoreActionItem[];
  availableItems?: RecordLookupItem[];
  validationErrors?: CbsScreenValidationError[];
  onSelectValidationTab?: (tab: string) => void;
  className?: string;
}

/**
 * Standard header toolbar for Core Banking forms.
 * Manages action triggers, record search bar, and validation drawer.
 */
export function CbsFormHeader({
  title,
  commandCode,
  recordId = "",
  onRecordIdChange,
  onRecordSearch,
  onReset,
  actionHandlers,
  onCreateNew,
  mode = CBS_IDLE_MODE,
  openFunction,
  recordStatus,
  submitting = false,
  access,
  moreActions = [],
  availableItems = [],
  validationErrors = [],
  onSelectValidationTab,
  className = "",
}: CbsFormHeaderProps) {
  const authLevel = useCbsAuthLevel();
  const recordBadges = [
    { title: "Record function", value: openFunction },
    {
      title: "Record status",
      value: recordStatus === undefined ? undefined : recordStatusName(recordStatus),
    },
  ].filter(({ value }) => value);
  const [inputVal, setInputVal] = React.useState(recordId);
  const [isDropdownOpen, setIsDropdownOpen] = React.useState(false);
  const [hasSearched, setHasSearched] = React.useState(false);
  const [pendingOnly, setPendingOnly] = React.useState(false);

  // Record ID lookup (GET + L) and new ID (GET + ID)
  const {
    items: lookupItems,
    loading: lookupLoading,
    failed: lookupFailed,
    generatingId,
    fetchRecordList,
    fetchNewRecordId,
  } = useRecordLookup(commandCode, availableItems);

  const [canDock, setCanDock] = React.useState(false);
  React.useEffect(() => {
    setCanDock(typeof window !== "undefined" && Boolean(window.opener));
  }, []);

  React.useEffect(() => {
    setInputVal(recordId);
  }, [recordId]);

  // Action 2: Chevron Dropdown open runs the record finder (`GET` + `L`), filtered by inputVal prefix
  const canFind = access.can(CBS_RECORD_ACTION.FIND);
  const handleDropdownOpenChange = React.useCallback(
    (open: boolean) => {
      setIsDropdownOpen(open);
      if (open && canFind) {
        fetchRecordList(inputVal.trim(), pendingOnly);
      }
    },
    [canFind, fetchRecordList, inputVal, pendingOnly],
  );
  const handlePendingOnlyChange = (pending: boolean) => {
    setPendingOnly(pending);
    if (canFind) fetchRecordList(inputVal.trim(), pending);
  };

  const itemsToDisplay = lookupItems.length > 0 || pendingOnly ? lookupItems : availableItems;

  // Action 1: Typing Record ID + Enter -> the screen loads the record
  const handlePerformSearch = (e?: React.SubmitEvent<HTMLFormElement>) => {
    if (e) e.preventDefault();
    const query = inputVal.trim();
    if (!query) return;

    setIsDropdownOpen(false);
    setHasSearched(true);
    onRecordSearch?.(query.toUpperCase());
  };

  // Selecting item from dropdown populates input field and closes dropdown
  const handleSelectRecord = (id: string) => {
    const cleanId = id.trim().toUpperCase();
    setInputVal(cleanId);
    setIsDropdownOpen(false);
    onRecordIdChange?.(cleanId);
  };

  // Action 3: New Button (+) -> asks the core for a new ID (`GET` + `ID`), then a new record
  const handleCreateNewClick = React.useCallback(async () => {
    try {
      const candidateId = inputVal.trim();
      const newId = await fetchNewRecordId(candidateId || undefined);
      if (newId) {
        setInputVal(newId);
        onRecordIdChange?.(newId);
        if (onCreateNew) {
          onCreateNew(newId);
        } else if (onRecordSearch) {
          onRecordSearch(newId);
        }
      }
    } catch (err) {
      logger.withContext("CBS_FORM_HEADER").warn("Failed to allocate new record sequence", err);
    }
  }, [fetchNewRecordId, inputVal, onRecordIdChange, onCreateNew, onRecordSearch]);

  const handleClearRecord = () => {
    setInputVal("");
    setHasSearched(false);
    onRecordIdChange?.("");
    onReset?.();
  };

  const handleInputChange = (val: string) => {
    setInputVal(val);
    onRecordIdChange?.(val);
  };

  return (
    <TooltipProvider delay={150}>
      <header
        className={`sticky top-0 z-20 bg-muted/40 border-b border-border/80 select-none ${className}`}
      >
        {/* ROW 1: Minimalist CBS Action Toolbar (Breaks naturally on small widths in exact order without scroll barriers) */}
        <div className="flex flex-wrap items-center gap-1.5 px-2 py-1 border-b border-border/50 bg-background/90 text-xs">
          <RecordActions
            mode={mode}
            command={commandCode}
            recordId={mode === CBS_IDLE_MODE ? inputVal : recordId || inputVal}
            recordStatus={recordStatus}
            submitting={submitting}
            access={access}
            handlers={actionHandlers}
          />

          <span className="h-4 w-px bg-border/60 mx-1 hidden sm:inline-block" />

          {/* More Actions Dropdown & Dedicated CTA (Automatic Base Inheritance + Extensions) */}
          <div className="flex items-center gap-1">
            <ActionMoreMenu
              moreActions={resolveMoreActions(commandCode, moreActions)}
              submitting={submitting}
              access={access}
            />
          </div>

          {/* Validation Checklist Indicator & Drawer (visible only in EDIT) */}
          {mode === CBS_EDIT_MODE && validationErrors.length > 0 && (
            <>
              <span className="h-4 w-px bg-border/60 mx-1 hidden sm:inline-block" />
              <CbsValidationChecklist
                errors={validationErrors}
                onSelectTab={onSelectValidationTab}
              />
            </>
          )}

          {/* Right Action: Back to Tab (Dock into main window) when in popup window mode */}
          {canDock && (
            <div className="ml-auto flex items-center pl-2">
              <ActionBtn
                onClick={() => {
                  if (typeof window !== "undefined") {
                    window.dispatchEvent(new CustomEvent(CBS_SCREEN_EVENT.DOCK_TO_SHELL));
                  }
                }}
                defaultTooltip="Back to tab bar"
                variant="ghost"
                className="size-7 w-7 text-muted-foreground hover:text-primary hover:bg-primary/10 transition-colors"
              >
                <ArrowDownToLine className="size-3.5" />
              </ActionBtn>
            </div>
          )}
        </div>

        {/* ROW 2: CBS Record Header: Label + Record ID Field + Add Button */}
        <div className="flex flex-wrap items-center gap-2 px-2.5 py-1 text-xs bg-muted/20">
          <span className="font-semibold text-foreground/90 text-xs tracking-tight shrink-0 whitespace-nowrap flex items-center">
            {title}
            {authLevel === 0 && (
              <span
                className="font-mono text-sm font-extrabold text-warning leading-none select-none ml-0.5"
                title="Zero-Auth Variant (Level 0)"
              >
                ,
              </span>
            )}
          </span>

          {mode === CBS_IDLE_MODE ? (
            <RecordLookupBar
              inputVal={inputVal}
              onInputChange={handleInputChange}
              onClear={handleClearRecord}
              onSubmit={handlePerformSearch}
              onSelectRecord={handleSelectRecord}
              onCreateNew={handleCreateNewClick}
              matchingItems={itemsToDisplay}
              isDropdownOpen={isDropdownOpen}
              onDropdownOpenChange={handleDropdownOpenChange}
              pendingOnly={pendingOnly}
              onPendingOnlyChange={handlePendingOnlyChange}
              hasSearched={hasSearched}
              submitting={submitting}
              loadingItems={lookupLoading}
              loadFailed={lookupFailed}
              generatingId={generatingId}
              canCreate={access.can(CBS_RECORD_ACTION.NEW_ID)}
            />
          ) : (
            <div className="flex items-center gap-1.5 shrink-0">
              <span className="font-mono text-2xs font-bold px-2 py-0.5 rounded-xs border border-border bg-background text-foreground shrink-0 shadow-2xs flex items-center gap-1.5">
                <Lock className="size-3 text-muted-foreground" />
                {inputVal.trim() ||
                  (mode === CBS_EDIT_MODE && !inputVal.trim()
                    ? "NEW"
                    : commandCode
                      ? `[${commandCode}]`
                      : "---")}
              </span>
              {recordBadges.map(({ title: badgeTitle, value }) => (
                <span
                  key={badgeTitle}
                  title={badgeTitle}
                  className="text-3xs font-mono px-1 py-0 rounded-xs bg-primary/10 text-primary border border-primary/20 shrink-0 font-medium"
                >
                  {value}
                </span>
              ))}
            </div>
          )}

          {commandCode && (
            <span className="text-3xs font-mono text-muted-foreground uppercase ml-auto hidden sm:inline-block">
              {commandCode}
            </span>
          )}
        </div>
      </header>
    </TooltipProvider>
  );
}
