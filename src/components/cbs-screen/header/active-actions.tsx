"use client";

import { ArrowUp, Check, Pause, Play, X } from "lucide-react";
import { useCbsAccess } from "@/hooks";
import type { CbsAccessResult } from "@/lib/cbs-access";
import { resolveCbsActionBar } from "@/lib/cbs-screen";
import type { CbsIdleMode, CbsScreenMode } from "@/types";
import { ActionBtn } from "./action-btn";

export interface ActiveActionsProps {
  mode: Exclude<CbsScreenMode, CbsIdleMode>;
  recordStatus?: string;
  recordInputter?: string;
  command?: string;
  recordId?: string;
  submitting?: boolean;
  access?: CbsAccessResult;
  onSubmit?: () => void;
  onValidate?: () => void;
  onHold?: () => void;
  onDelete?: () => void;
  onAuthorize?: () => void;
  onReverse?: () => void;
  onProcessAction?: () => void;
  onReturnToSearch?: () => void;
}

/**
 * Active form state action buttons: Commit (✓), Validate (?✓), Hold (❚❚), Delete (✕), Authorize (✓✓), Reverse (✕✓), Verify (▶), Return (⬆).
 */
export function ActiveActions({
  mode,
  recordStatus,
  recordInputter,
  command,
  recordId = "",
  submitting = false,
  access,
  onSubmit,
  onValidate,
  onHold,
  onDelete,
  onAuthorize,
  onReverse,
  onProcessAction,
  onReturnToSearch,
}: ActiveActionsProps) {
  const sessionAccess = useCbsAccess({ mode, recordStatus, recordInputter });
  const actions = resolveCbsActionBar({
    mode,
    recordStatus,
    command,
    submitting,
    access: access ?? sessionAccess,
    onSubmit,
    onValidate,
    onHold,
    onDelete,
    onAuthorize,
    onReverse,
    onProcessAction,
    onReturnToSearch,
  });

  const baseCmd = (command || "").trim().toUpperCase();
  const cleanId = recordId.trim().toUpperCase();

  return (
    <div className="flex items-center gap-1 shrink-0">
      {/* 1. Commit / Save Record (✓) */}
      <ActionBtn
        onClick={onSubmit}
        enabled={actions.commit.enabled}
        reason={actions.commit.reason}
        commandPreview={baseCmd ? `${baseCmd} I ${cleanId}`.trim() : undefined}
        defaultTooltip="Save / Commit Record (✓)"
      >
        <Check className="size-3 stroke-[2.5]" />
      </ActionBtn>

      {/* 2. Validate Onsite Rules (?✓) */}
      <ActionBtn
        onClick={onValidate}
        enabled={actions.validate.enabled}
        reason={actions.validate.reason}
        commandPreview={baseCmd ? `${baseCmd} V ${cleanId}`.trim() : undefined}
        defaultTooltip="Validate Rules & Integrity (?✓)"
      >
        <span className="text-2xs font-mono leading-none tracking-tighter select-none font-bold">
          ?✓
        </span>
      </ActionBtn>

      {/* 3. Hold Draft (❚❚) */}
      <ActionBtn
        onClick={onHold}
        enabled={actions.hold.enabled}
        reason={actions.hold.reason}
        commandPreview={baseCmd ? `${baseCmd} H ${cleanId}`.trim() : undefined}
        defaultTooltip="Hold Draft (❚❚)"
      >
        <Pause className="size-3 fill-current" />
      </ActionBtn>

      {/* 4. Delete / Reverse (✕) */}
      <ActionBtn
        onClick={onDelete}
        enabled={actions.delete.enabled}
        reason={actions.delete.reason}
        commandPreview={baseCmd ? `${baseCmd} D ${cleanId}`.trim() : undefined}
        defaultTooltip="Delete / Reverse Record (✕)"
        variant="destructive"
      >
        <X className="size-3 stroke-[2.5]" />
      </ActionBtn>

      {/* 5. Authorize Record (✓✓) */}
      <ActionBtn
        onClick={onAuthorize}
        enabled={actions.authorize.enabled}
        reason={actions.authorize.reason}
        commandPreview={baseCmd && cleanId ? `${baseCmd} A ${cleanId}` : undefined}
        defaultTooltip="Authorize Record (✓✓)"
      >
        <span className="text-2xs font-mono leading-none tracking-tighter select-none font-bold">
          ✓✓
        </span>
      </ActionBtn>

      {/* 6. Authorize Reversal (✕✓) */}
      <ActionBtn
        onClick={onReverse}
        enabled={actions.reverse.enabled}
        reason={actions.reverse.reason}
        commandPreview={baseCmd && cleanId ? `${baseCmd} R ${cleanId}` : undefined}
        defaultTooltip="Authorize Reversal (✕✓)"
      >
        <span className="text-3xs font-mono leading-none tracking-tighter select-none font-bold">
          ✕✓
        </span>
      </ActionBtn>

      {/* 7. Verify / Process Action (▶) */}
      <ActionBtn
        onClick={onProcessAction}
        enabled={actions.process.enabled}
        reason={actions.process.reason}
        commandPreview={baseCmd && cleanId ? `${baseCmd} P ${cleanId}` : undefined}
        defaultTooltip="Process / Verify (▶)"
      >
        <Play className="size-3 fill-current" />
      </ActionBtn>

      {/* 8. Reset / Return to App Screen (⬆) */}
      <ActionBtn
        onClick={onReturnToSearch}
        enabled={actions.returnToSearch.enabled}
        reason={actions.returnToSearch.reason}
        commandPreview={baseCmd || undefined}
        defaultTooltip="Return to App Screen (⬆)"
      >
        <ArrowUp className="size-3 stroke-[2.5]" />
      </ActionBtn>
    </div>
  );
}
