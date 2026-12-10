"use client";

import { ChevronLeft, ChevronRight, ChevronsLeft } from "lucide-react";
import { Button } from "@/components/ui/button";

export interface InquiryPaginationProps {
  currentPage: number;
  pageSize: number;
  /** A full page came back, so the core may have more (it sends no total) */
  hasMore: boolean;
  onPageChange: (page: number) => void;
}

/** First, Previous, the page number and Next: each page is fetched from the core. */
export function InquiryPagination({
  currentPage,
  pageSize,
  hasMore,
  onPageChange,
}: InquiryPaginationProps) {
  return (
    <div className="flex items-center justify-end px-2 py-0.5 h-6.5 bg-card/60 border border-border/80 rounded text-2xs select-none shadow-2xs">
      <div className="flex items-center gap-1.5">
        {/* Fixed Rows Per Page (configured by Inquiry, non-editable) */}
        <div className="flex items-center gap-1 font-mono text-3xs text-muted-foreground border-r border-border/50 pr-1.5">
          <span>Rows:</span>
          <span className="font-semibold text-foreground">{pageSize}</span>
        </div>

        <div className="flex items-center gap-0.5">
          <Button
            variant="ghost"
            size="icon-xs"
            onClick={() => onPageChange(1)}
            disabled={currentPage <= 1}
            className="size-5 rounded"
            title="First page"
          >
            <ChevronsLeft className="size-2.5" />
          </Button>
          <Button
            variant="ghost"
            size="icon-xs"
            onClick={() => onPageChange(Math.max(1, currentPage - 1))}
            disabled={currentPage <= 1}
            className="size-5 rounded"
            title="Previous page"
          >
            <ChevronLeft className="size-2.5" />
          </Button>

          <span className="text-3xs font-mono px-1 text-muted-foreground">Page {currentPage}</span>

          <Button
            variant="ghost"
            size="icon-xs"
            onClick={() => onPageChange(currentPage + 1)}
            disabled={!hasMore}
            className="size-5 rounded"
            title="Next page"
          >
            <ChevronRight className="size-2.5" />
          </Button>
        </div>
      </div>
    </div>
  );
}
