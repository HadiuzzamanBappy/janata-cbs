"use client";

import { ArrowUp, Check, Pause, Pencil, Play, Search, Wrench, X } from "lucide-react";
import type * as React from "react";
import { CBS_RECORD_ACTION, type CbsAccessResult, type CbsRecordAction } from "@/lib/cbs-access";
import { resolveCbsActionBar } from "@/lib/cbs-screen";
import { CbsRecordFunction, CbsRecordStatus, type CbsScreenMode } from "@/types";
import { ActionBtn } from "./action-btn";

export interface RecordActionsProps {
  mode: CbsScreenMode;
  command?: string;
  /** The record ID: typed in the lookup (IDLE) or open (VIEW, EDIT) */
  recordId?: string;
  /** The open record's status: on a held draft, Delete discards the draft */
  recordStatus?: CbsRecordStatus;
  submitting?: boolean;
  access: CbsAccessResult;
  handlers: Partial<Record<CbsRecordAction, () => void>>;
}

interface ButtonLook {
  readonly icon: React.ReactNode;
  readonly tooltip: string;
  /** The typed command that does the same, when there is one */
  readonly letter?: string;
  readonly destructive?: true;
}

const glyph = (text: string, size = "text-2xs") => (
  <span className={`${size} font-mono leading-none tracking-tighter select-none font-bold`}>
    {text}
  </span>
);

/** How each toolbar button looks; which buttons show and whether they are enabled is the bar's. */
const LOOKS: Partial<Record<CbsRecordAction, ButtonLook>> = {
  [CBS_RECORD_ACTION.AMEND]: {
    icon: <Pencil className="size-3" />,
    tooltip: "Edit Record",
    letter: CbsRecordFunction.INPUT,
  },
  [CBS_RECORD_ACTION.LOAD]: {
    icon: <Search className="size-3" />,
    tooltip: "View Details",
    letter: CbsRecordFunction.SEE,
  },
  [CBS_RECORD_ACTION.MANAGE]: {
    icon: <Wrench className="size-3" />,
    tooltip: "Manage Record: verify, authorize or reject",
    letter: CbsRecordFunction.AUTHORIZE,
  },
  [CBS_RECORD_ACTION.VERIFY]: {
    icon: <Play className="size-3 fill-current" />,
    tooltip: "Verify Record (▶): a step before Authorize on level 2 or more",
  },
  [CBS_RECORD_ACTION.AUTHORIZE]: { icon: glyph("✓✓"), tooltip: "Authorize Record (✓✓)" },
  [CBS_RECORD_ACTION.REJECT]: {
    icon: glyph("✕✓", "text-3xs"),
    tooltip: "Reject Record: drops the pending change (✕✓)",
  },
  [CBS_RECORD_ACTION.DELETE]: {
    icon: <X className="size-3 stroke-[2.5]" />,
    tooltip: "Delete Record (✕)",
    destructive: true,
  },
  [CBS_RECORD_ACTION.COMMIT]: {
    icon: <Check className="size-3 stroke-[2.5]" />,
    tooltip: "Save / Commit Record (✓)",
  },
  [CBS_RECORD_ACTION.VALIDATE]: { icon: glyph("?✓"), tooltip: "Validate Rules & Integrity (?✓)" },
  [CBS_RECORD_ACTION.HOLD]: {
    icon: <Pause className="size-3 fill-current" />,
    tooltip: "Hold Draft (❚❚)",
  },
  [CBS_RECORD_ACTION.RETURN]: {
    icon: <ArrowUp className="size-3 stroke-[2.5]" />,
    tooltip: "Return to App Screen (⬆)",
  },
};

/** The actions that ask before they run. */
export type ConfirmedAction = typeof CBS_RECORD_ACTION.DELETE | typeof CBS_RECORD_ACTION.REJECT;

/** What the operator is asked before a Delete, a discarded draft or a Reject. */
export function confirmationOf(
  action: ConfirmedAction,
  recordId: string,
  recordStatus?: CbsRecordStatus,
): { readonly title: string; readonly description: string; readonly confirmText: string } {
  if (action === CBS_RECORD_ACTION.REJECT) {
    return {
      title: "Reject record?",
      description: `Reject #${recordId}? The pending change is dropped; a live record stays as it is.`,
      confirmText: "Reject",
    };
  }
  return recordStatus === CbsRecordStatus.IHLD
    ? {
        title: "Discard draft?",
        description: `Discard your held draft of #${recordId}?`,
        confirmText: "Discard Draft",
      }
    : {
        title: "Delete record?",
        description: `Delete #${recordId}? The core decides whether it needs approval first.`,
        confirmText: "Delete",
      };
}

/** The toolbar of a form state: the buttons `RECORD_ACTIONS` gives that state, in its order. */
export function RecordActions({
  mode,
  command = "",
  recordId = "",
  recordStatus,
  submitting = false,
  access,
  handlers,
}: RecordActionsProps) {
  const items = resolveCbsActionBar({ mode, searchVal: recordId, submitting, access, handlers });
  const baseCmd = command.trim().toUpperCase();
  const cleanId = recordId.trim().toUpperCase();

  return (
    <div className="flex items-center gap-1 shrink-0">
      {items.map(({ action, enabled }) => {
        const look = LOOKS[action];
        if (!look) return null;
        const preview =
          action === CBS_RECORD_ACTION.RETURN
            ? baseCmd || undefined
            : look.letter && baseCmd && cleanId
              ? `${baseCmd} ${look.letter} ${cleanId}`
              : undefined;
        return (
          <ActionBtn
            key={action}
            onClick={handlers[action]}
            enabled={enabled}
            commandPreview={preview}
            defaultTooltip={
              action === CBS_RECORD_ACTION.DELETE && recordStatus === CbsRecordStatus.IHLD
                ? "Discard Draft (✕)"
                : look.tooltip
            }
            variant={look.destructive ? "destructive" : "default"}
          >
            {look.icon}
          </ActionBtn>
        );
      })}
    </div>
  );
}
