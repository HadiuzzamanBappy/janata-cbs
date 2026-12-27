import * as React from "react";
import { ConfirmDialog } from "@/components/feedback/confirm-dialog";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useCbsAccess } from "@/hooks";
import {
  CBS_RECORD_ACTION,
  type CbsRecordAction,
  recordActionRow,
  resolveRecordStatus,
} from "@/lib/cbs-access";
import { useCbsHotkeys } from "@/lib/cbs-hotkeys";
import { type CbsScreenScaffoldProps, resolveCbsActionBar } from "@/lib/cbs-screen";
import { CBS_IDLE_MODE, CBS_INQUIRY_STEP } from "@/types";
import { CbsFormHeader } from "./header/cbs-form-header";
import { CbsInquiryHeader } from "./header/cbs-inquiry-header";
import { useGuardedAction } from "./hooks/use-guarded-action";
import { CbsIdleState } from "./states/cbs-idle-state";

/**
 * Universal Screen Scaffold for all Core Banking Workbench screens.
 *
 * Responsibilities:
 * 1. Enables each button of `RECORD_ACTIONS` via `useCbsAccess` (right, open function and status,
 *    state, Four-Eyes), and
 *    opens a record through `onOpen` with the function the button's row names.
 * 2. Wires minimal banking terminal hotkeys (F2, Esc, F5, F6, F7, F8, F10) via `useCbsHotkeys`,
 *    each only when its toolbar button is enabled.
 * 3. Intercepts navigation when dirty via `useGuardedAction`, and asks before Delete and Reverse.
 * 4. Adapts layout between Form Tabs, Tabular Inquiries, and Dynamic Form Grids.
 */
/** The actions that ask before they run. */
type ConfirmedAction = typeof CBS_RECORD_ACTION.DELETE | typeof CBS_RECORD_ACTION.REVERSE;

export function CbsScreenScaffold<TTab extends string = string>({
  // 1. Screen Identity & Mode
  title,
  commandCode,
  recordId = "",
  mode = CBS_IDLE_MODE,
  recordOrigin = null,
  openFunction = null,

  // 2. State & Audit Context
  isDirty = false,
  submitting = false,
  auditContext,

  // 3. Navigation & Search Callbacks
  onRecordIdChange,
  onOpen,
  onCreateNew,
  onReturnToSearch,
  onReset,

  // 4. Banking Mutation Callbacks (RIDASHL)
  onSubmit,
  onValidate,
  onHold,
  onDelete,
  onVerify,
  onAuthorize,
  onReverse,

  // 5. Lookup & Toolbar Extras
  availableItems = [],
  moreActions = [],
  validationErrors = [],

  // 6. Inquiry-Specific Callbacks
  inquiryStep,
  onInquiryBackToSelection,
  onInquiryRefresh,
  onInquiryPrintLocal,
  onInquiryExportCSV,
  onInquiryExportHTML,
  onInquiryExportXML,

  // 7. Layout & Presentation
  variant = "system",
  tabs = [],
  activeTab,
  onActiveTabChange,
  rightTabContent,
  idleMessage,
  children,
  className = "",
}: CbsScreenScaffoldProps<TTab>) {
  // ===========================================================================
  // 1. ACCESS GATE (each button's right, state, open record, and Four-Eyes)
  // ===========================================================================
  const access = useCbsAccess({
    recordInputter: auditContext?.inputter,
    recordOrigin,
    recordStatus: auditContext?.recordStatus,
    openFunction,
    mode,
  });

  // ===========================================================================
  // 2. DIRTY NAVIGATION GUARDS (Intercepts navigation on unsaved changes)
  // ===========================================================================
  const guarded = useGuardedAction({ isDirty });

  const handleGuardedReturn = () => guarded.guard(onReturnToSearch);
  const handleGuardedCreateNew = (newId?: string) => guarded.guard(() => onCreateNew?.(newId));
  /** A button that opens a record: `onOpen` with the function its `RECORD_ACTIONS` row names. */
  const openWith = (action: CbsRecordAction) => {
    const opensWith = recordActionRow(action)?.openFunction;
    if (!onOpen || !opensWith) return undefined;
    return (id: string) => onOpen(id, opensWith);
  };
  const openPicked = openWith(CBS_RECORD_ACTION.FIND);
  const handleGuardedRecordSearch = (searchedId: string) => {
    guarded.guard(() => {
      openPicked?.(searchedId.toUpperCase());
    });
  };
  /** Edit (Amend), View and Manage open the record whose ID the screen shows. */
  const openShown = (action: CbsRecordAction) => {
    const open = openWith(action);
    return open && recordId.trim() ? () => open(recordId.trim()) : undefined;
  };

  // Delete and Reverse ask first: no mode chosen on purpose stands in front of them any more
  const [pendingConfirm, setPendingConfirm] = React.useState<ConfirmedAction | null>(null);
  const confirmFirst = (action: ConfirmedAction, run?: () => void) =>
    run ? () => setPendingConfirm(action) : undefined;
  const confirmedRun = pendingConfirm === CBS_RECORD_ACTION.DELETE ? onDelete : onReverse;

  const actionHandlers: Partial<Record<CbsRecordAction, () => void>> = {
    [CBS_RECORD_ACTION.LOAD]: openShown(CBS_RECORD_ACTION.LOAD),
    [CBS_RECORD_ACTION.AMEND]: openShown(CBS_RECORD_ACTION.AMEND),
    [CBS_RECORD_ACTION.MANAGE]: openShown(CBS_RECORD_ACTION.MANAGE),
    [CBS_RECORD_ACTION.VERIFY]: onVerify,
    [CBS_RECORD_ACTION.AUTHORIZE]: onAuthorize,
    [CBS_RECORD_ACTION.REVERSE]: confirmFirst(CBS_RECORD_ACTION.REVERSE, onReverse),
    [CBS_RECORD_ACTION.DELETE]: confirmFirst(CBS_RECORD_ACTION.DELETE, onDelete),
    [CBS_RECORD_ACTION.COMMIT]: onSubmit,
    [CBS_RECORD_ACTION.VALIDATE]: onValidate,
    [CBS_RECORD_ACTION.HOLD]: onHold,
    [CBS_RECORD_ACTION.RETURN]: onReturnToSearch ? handleGuardedReturn : undefined,
  };

  // ===========================================================================
  // 3. TERMINAL HOTKEYS (F2: New, Esc: Return, F5: Save, F6: Hold, F7: Validate, F8: Auth, F10: Delete)
  // ===========================================================================
  // A hotkey works only when its toolbar button is enabled in this state
  const enabledActions = new Set(
    resolveCbsActionBar({ mode, submitting, access, handlers: actionHandlers })
      .filter((item) => item.enabled)
      .map((item) => item.action),
  );
  const whenEnabled = (action: CbsRecordAction) =>
    enabledActions.has(action) ? actionHandlers[action] : undefined;
  useCbsHotkeys({
    enabled: true,
    handlers: {
      onCreateNew: handleGuardedCreateNew,
      onCommit: whenEnabled(CBS_RECORD_ACTION.COMMIT),
      onHold: whenEnabled(CBS_RECORD_ACTION.HOLD),
      onValidate: whenEnabled(CBS_RECORD_ACTION.VALIDATE),
      // F8 authorizes only; it never turns into Reverse
      onAuthorize: whenEnabled(CBS_RECORD_ACTION.AUTHORIZE),
      onDelete: whenEnabled(CBS_RECORD_ACTION.DELETE),
      onReturn: handleGuardedReturn,
    },
  });

  // ===========================================================================
  // 4. PRESENTATION CANVAS (Header, Body, and Guard Dialog)
  // ===========================================================================
  return (
    <div
      className={`flex flex-col h-full w-full bg-background overflow-hidden select-none font-sans ${className}`}
    >
      {/* 4.1 TOP CBS HEADER */}
      {variant === "inquiry" ? (
        inquiryStep === CBS_INQUIRY_STEP.RESULTS ? (
          <CbsInquiryHeader
            title={title}
            commandCode={commandCode}
            onBackToSelection={onInquiryBackToSelection}
            onRefresh={onInquiryRefresh}
            onPrintLocal={onInquiryPrintLocal}
            onExportCSV={onInquiryExportCSV}
            onExportHTML={onInquiryExportHTML}
            onExportXML={onInquiryExportXML}
            validationErrors={validationErrors}
          />
        ) : null
      ) : (
        <CbsFormHeader
          title={title}
          commandCode={commandCode}
          recordId={recordId}
          onRecordIdChange={(newId) => onRecordIdChange?.(newId.toUpperCase())}
          onRecordSearch={handleGuardedRecordSearch}
          onCreateNew={handleGuardedCreateNew}
          onReset={onReset}
          actionHandlers={actionHandlers}
          mode={mode}
          openFunction={openFunction}
          recordStatus={recordOrigin ? resolveRecordStatus(auditContext, recordOrigin) : undefined}
          submitting={submitting}
          access={access}
          availableItems={availableItems}
          moreActions={moreActions}
          validationErrors={validationErrors}
          onSelectValidationTab={(tab) => onActiveTabChange?.(tab as TTab)}
        />
      )}

      {/* 4.2 MAIN BODY CANVAS */}
      <div className="flex-1 overflow-hidden p-2 flex flex-col min-h-0">
        {mode === CBS_IDLE_MODE && variant !== "inquiry" ? (
          <div className="h-full flex flex-col items-center justify-center">
            <CbsIdleState title={title} customMessage={idleMessage} />
          </div>
        ) : variant === "system" ? (
          <div className="flex flex-col h-full overflow-hidden min-h-0">
            <Tabs
              value={activeTab || tabs[0]?.id}
              onValueChange={(val) => onActiveTabChange?.(val as TTab)}
              className="flex-1 flex flex-col overflow-hidden min-h-0 gap-1.5"
            >
              {/* TAB STRIP: Single-line fluid scroll on narrow viewports without multi-line layout jumping */}
              <div className="border-b border-border/70 pb-1 flex items-center justify-between shrink-0 gap-2 overflow-hidden">
                <div className="flex-1 min-w-0 overflow-x-auto no-scrollbar scroll-smooth flex items-center">
                  <TabsList className="h-7 bg-muted/60 p-0.5 rounded-sm inline-flex w-max shrink-0">
                    {tabs.map((tab) => {
                      const errorCount =
                        tab.badgeCount !== undefined
                          ? tab.badgeCount
                          : validationErrors.filter((e) => e.tab === tab.id).length;

                      return (
                        <TabsTrigger
                          key={tab.id}
                          value={tab.id}
                          className="h-6 px-2.5 text-xs rounded-xs gap-1.5 data-[state=active]:bg-background data-[state=active]:text-foreground data-[state=active]:shadow-2xs font-medium cursor-pointer shrink-0"
                        >
                          {tab.icon}
                          <span className="whitespace-nowrap">{tab.label}</span>
                          {errorCount > 0 && (
                            <Badge
                              variant="destructive"
                              className="ml-1 h-3.5 min-w-3.5 px-1 text-3xs rounded-xs shrink-0"
                            >
                              {errorCount}
                            </Badge>
                          )}
                        </TabsTrigger>
                      );
                    })}
                  </TabsList>
                </div>

                {/* Right Tab Extra Action (e.g. status tags) */}
                {rightTabContent && (
                  <div className="flex items-center gap-2 pr-1 shrink-0">{rightTabContent}</div>
                )}
              </div>

              {/* TAB CONTENTS */}
              {tabs.map((tab) => (
                <TabsContent
                  key={tab.id}
                  value={tab.id}
                  className="flex-1 h-full flex flex-col overflow-hidden min-h-0 m-0"
                >
                  {tab.content}
                </TabsContent>
              ))}
            </Tabs>
          </div>
        ) : (
          /* Form / Inquiry / Dynamic Engine Body */
          <div className="flex-1 flex flex-col overflow-hidden min-h-0">{children}</div>
        )}
      </div>

      {/* 4.3 UNSAVED CHANGES CONFIRMATION DIALOG */}
      <ConfirmDialog
        open={guarded.isConfirmOpen}
        onOpenChange={(open) => {
          if (!open) guarded.cancelPending();
        }}
        title={guarded.title}
        description={guarded.message}
        variant="destructive"
        confirmText="Discard & Proceed"
        cancelText="Keep Editing"
        onConfirm={guarded.confirmPending}
      />

      {/* 4.4 DELETE / REVERSE CONFIRMATION */}
      <ConfirmDialog
        open={pendingConfirm !== null}
        onOpenChange={(open) => {
          if (!open) setPendingConfirm(null);
        }}
        title={pendingConfirm === CBS_RECORD_ACTION.DELETE ? "Delete record?" : "Reverse record?"}
        description={
          pendingConfirm === CBS_RECORD_ACTION.DELETE
            ? `Delete #${recordId}? The core decides whether it can be deleted.`
            : `Reverse #${recordId}? A pending copy is rejected; a live record is reversed.`
        }
        variant="destructive"
        confirmText={pendingConfirm === CBS_RECORD_ACTION.DELETE ? "Delete" : "Reverse"}
        cancelText="Cancel"
        onConfirm={() => {
          setPendingConfirm(null);
          confirmedRun?.();
        }}
      />
    </div>
  );
}
