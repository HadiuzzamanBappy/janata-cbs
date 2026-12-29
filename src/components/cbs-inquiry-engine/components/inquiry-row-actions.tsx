"use client";

import { Eye, Pencil, Play, ShieldCheck } from "lucide-react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { hasAccessibilityRight } from "@/lib/cbs-access";
import { cbsCommand } from "@/lib/cbs-command";
import type { InquiryRowAction } from "@/lib/cbs-inquiry-spec";
import { cn } from "@/lib/core-utils";
import {
  type CbsCommandLetter,
  CbsRecordFunction,
  type CbsUserSecurityContext,
  openFunctionOfLetter,
} from "@/types";

/** The icon follows the letter in the template (`A` shows the authorize icon); it decides nothing. */
const FUNCTION_ICONS: Partial<Record<CbsCommandLetter, typeof Eye>> = {
  [CbsRecordFunction.SEE]: Eye,
  [CbsRecordFunction.INPUT]: Pencil,
  [CbsRecordFunction.AUTHORIZE]: ShieldCheck,
};

/**
 * Whether a row button can run: the same check as a typed command. It needs a value for each of
 * the command's fields, and the right of the function its letter opens the record with
 * (`openFunctionOfLetter`). The screen it opens applies the rights and Four-Eyes of its own
 * buttons.
 */
function canRun(action: InquiryRowAction, user: CbsUserSecurityContext | null): boolean {
  return (
    Boolean(action.command) &&
    hasAccessibilityRight(user?.accessibility, openFunctionOfLetter(action.func))
  );
}

export interface InquiryRowActionsProps {
  actions: readonly InquiryRowAction[];
  user: CbsUserSecurityContext | null;
}

export function InquiryRowActions({ actions, user }: InquiryRowActionsProps) {
  if (actions.length === 0) return null;
  return (
    <div className="flex items-center gap-0.5 justify-center">
      {actions.map((action, idx) => {
        const enabled = canRun(action, user);
        const Icon = (action.func && FUNCTION_ICONS[action.func]) || Play;
        return (
          <Tooltip key={`${idx}:${action.label}`} disabled={!enabled}>
            <TooltipTrigger
              render={
                <button
                  type="button"
                  aria-label={action.label}
                  aria-disabled={!enabled}
                  onClick={() => {
                    if (enabled) cbsCommand.execute(action.command);
                  }}
                  data-cbs-command={enabled ? action.command : undefined}
                  data-cbs-link-handled="true"
                  className={cn(
                    "inline-flex items-center justify-center size-5 rounded text-muted-foreground transition-colors",
                    enabled
                      ? "cursor-pointer hover:bg-primary/15 hover:text-primary"
                      : "opacity-40 cursor-not-allowed",
                  )}
                >
                  <Icon
                    className={cn(
                      "size-2.5",
                      action.func === CbsRecordFunction.AUTHORIZE && "text-warning",
                    )}
                  />
                </button>
              }
            />
            <TooltipContent className="text-2xs font-medium">
              {`${action.label}: ${action.command}`}
            </TooltipContent>
          </Tooltip>
        );
      })}
    </div>
  );
}
