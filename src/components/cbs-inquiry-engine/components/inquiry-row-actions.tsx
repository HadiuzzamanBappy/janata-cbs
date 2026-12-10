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
  [CbsRecordFunction.INSERT]: Pencil,
  [CbsRecordFunction.AUTHORIZE]: ShieldCheck,
};

/**
 * Why a row button can't run, or null: the same check as a typed command. It needs a value for
 * each of the command's fields, and the right of the function its letter opens the record with
 * (`openFunctionOfLetter`). The screen it opens applies the rights and Four-Eyes of its own
 * buttons.
 */
function disableReason(
  action: InquiryRowAction,
  user: CbsUserSecurityContext | null,
): string | null {
  if (!action.command) return "This row has no value for the command's fields";
  const right = openFunctionOfLetter(action.func);
  if (!hasAccessibilityRight(user?.accessibility, right)) {
    return `Access Denied: Missing '${right}' capability in user profile.`;
  }
  return null;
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
        const reason = disableReason(action, user);
        const Icon = (action.func && FUNCTION_ICONS[action.func]) || Play;
        return (
          <Tooltip key={`${idx}:${action.label}`}>
            <TooltipTrigger
              render={
                <button
                  type="button"
                  aria-label={action.label}
                  aria-disabled={Boolean(reason)}
                  onClick={() => {
                    if (!reason) cbsCommand.execute(action.command);
                  }}
                  data-cbs-command={reason ? undefined : action.command}
                  data-cbs-link-handled="true"
                  className={cn(
                    "inline-flex items-center justify-center size-5 rounded text-muted-foreground transition-colors",
                    reason
                      ? "opacity-40 cursor-not-allowed"
                      : "cursor-pointer hover:bg-primary/15 hover:text-primary",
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
              {reason ? `${action.label}: ${reason}` : `${action.label}: ${action.command}`}
            </TooltipContent>
          </Tooltip>
        );
      })}
    </div>
  );
}
