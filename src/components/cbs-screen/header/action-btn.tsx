"use client";

import type * as React from "react";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

export interface ActionBtnProps {
  onClick?: () => void;
  enabled?: boolean;
  defaultTooltip: string;
  commandPreview?: string;
  variant?: "default" | "destructive" | "ghost";
  className?: string;
  children: React.ReactNode;
}

/**
 * Universal atomic action button for CBS screen headers.
 * Standardizes button sizing (h-7 w-9), accessible tooltips, and disabled states.
 * A disabled button has no tooltip; it stays focusable (`aria-disabled`), so sending doesn't lose the focus.
 * Connects to AppTargetPreview via data-cbs-preview and flags data-cbs-link-handled to avoid hijacking onClick.
 */
export function ActionBtn({
  onClick,
  enabled = true,
  defaultTooltip,
  commandPreview,
  variant = "default",
  className,
  children,
}: ActionBtnProps) {
  return (
    <Tooltip disabled={!enabled}>
      <TooltipTrigger
        render={
          <Button
            type="button"
            variant={variant}
            size="icon-sm"
            onClick={onClick}
            disabled={!enabled}
            focusableWhenDisabled
            data-cbs-preview={enabled && commandPreview ? commandPreview : undefined}
            data-cbs-link-handled="true"
            className={`h-7 w-9 shadow-xs shrink-0 aria-disabled:opacity-40 aria-disabled:cursor-not-allowed ${className || ""}`.trim()}
          >
            {children}
          </Button>
        }
      />
      <TooltipContent className="text-xs">{defaultTooltip}</TooltipContent>
    </Tooltip>
  );
}
