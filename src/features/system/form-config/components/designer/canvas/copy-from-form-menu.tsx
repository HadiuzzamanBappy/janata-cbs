/**
 * @fileoverview "Copy from form" on the empty canvas: starts a form from another one of its model.
 *
 * @module features/system/form-config/components/designer/canvas/copy-from-form-menu
 */

"use client";

import { useQuery } from "@tanstack/react-query";
import { ChevronDown, Copy } from "lucide-react";
import * as React from "react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cbsQueries, formConfigRecordId } from "@/lib/cbs-client";

export interface CopyFromFormMenuProps {
  /** The open form, left out of the list */
  formId: string;
  onCopy: (sourceId: string) => Promise<void>;
}

/** Lists the model's other live forms (base and versions); nothing is drawn when it has none. */
export function CopyFromFormMenu({ formId, onCopy }: CopyFromFormMenuProps) {
  const modelKey = formId.split(",")[0];
  const { data: formIds = [], error } = useQuery(cbsQueries.formConfig.modelFormIds(modelKey));
  const [copying, setCopying] = React.useState(false);

  if (error) {
    return (
      <p className="text-2xs text-muted-foreground">
        Other forms of this model could not be listed: {error.message}
      </p>
    );
  }

  const openId = formConfigRecordId(formId);
  const sources = formIds.filter((id) => formConfigRecordId(id) !== openId);
  if (sources.length === 0) return null;

  const handleCopy = async (sourceId: string) => {
    setCopying(true);
    await onCopy(sourceId);
    setCopying(false);
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        disabled={copying}
        render={
          <Button size="sm" variant="secondary" className="h-8 text-xs gap-1.5 shadow-xs">
            <Copy className="size-3.5 text-primary" />
            {copying ? "Copying…" : `Copy from form (${sources.length})`}
            <ChevronDown className="size-3 text-muted-foreground" />
          </Button>
        }
      />
      <DropdownMenuContent align="center" className="w-auto max-h-64">
        {sources.map((id) => (
          <DropdownMenuItem
            key={id}
            onClick={() => void handleCopy(id)}
            className="text-xs font-mono cursor-pointer"
          >
            {id}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
