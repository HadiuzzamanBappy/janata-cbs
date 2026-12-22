/**
 * @fileoverview Fixed banking audit trailer container for CBS dynamic forms.
 * Displays maker-checker authorization trails, branch codes, revision numbers,
 * and operation timestamps using standard FieldRow components.
 *
 * @module form-engine/containers/audit-container
 */

"use client";

import { cn, formatDateTime, toIsoDateTime } from "@/lib/core-utils";
import { type AuditStamp, recordStatusOf } from "@/lib/data-schemas";
import { CBS_RECORD_STATUS_DEFINITIONS, CbsRecordStatus, recordStatusName } from "@/types";
import { FieldRow } from "../fields/field-row";

export interface AuditContainerProps {
  /** The record's audit stamp as the core sent it (`auditData`) */
  audit?: AuditStamp | null;
  /** The status to show instead of the stamp's (`NEW` for a record not saved yet) */
  status?: CbsRecordStatus;
  className?: string;
  variant?: "inline" | "card";
}

/**
 * Each row shows only what the core sent. A missing value is "—", never a stand-in: an audit
 * trail that invents a status, branch or maker misleads the operator about a real record.
 */
interface AuditFieldSpec {
  key: keyof AuditStamp;
  label: string;
  enrichText: string;
}

const RECORD_STATUS_LEGEND = Object.values(CBS_RECORD_STATUS_DEFINITIONS)
  .filter((def) => def.code !== CbsRecordStatus.NEW)
  .map((def) => `${def.name} = ${def.label}`)
  .join(", ");

const AUDIT_FIELD_SPECS: readonly AuditFieldSpec[] = [
  {
    key: "recordStatus",
    label: "Record Status",
    enrichText: `Lifecycle status of this record (${RECORD_STATUS_LEGEND}).`,
  },
  {
    key: "currNumber",
    label: "Revision No",
    enrichText: "Sequential version counter incremented on every record amendment.",
  },
  {
    key: "branchCode",
    label: "Branch Code",
    enrichText: "Originating bank branch code where this record was booked.",
  },
  {
    key: "inputter",
    label: "Inputter",
    enrichText:
      "User ID of the maker who created or last modified this record under Four-Eyes control.",
  },
  {
    key: "inputDateTime",
    label: "Input Time",
    enrichText: "Server timestamp when the maker submitted the record.",
  },
  {
    key: "authorizer",
    label: "Authorizer",
    enrichText: "User ID of the supervisor who verified and approved the record (Checker).",
  },
  {
    key: "authDateTime",
    label: "Authorizer Time",
    enrichText: "Server timestamp when the checker authorized the record.",
  },
] as const;

const TIME_KEYS: ReadonlySet<keyof AuditStamp> = new Set(["inputDateTime", "authDateTime"]);

/** A row's text: the status by its name, a time in bank time (with or without an offset), else as sent. */
function auditText(key: keyof AuditStamp, audit: AuditStamp, status?: CbsRecordStatus): string {
  if (key === "recordStatus") return status === undefined ? "" : recordStatusName(status);
  const raw = audit[key];
  const text = raw !== undefined && raw !== null ? String(raw).trim() : "";
  if (!TIME_KEYS.has(key)) return text;
  const iso = toIsoDateTime(text);
  return formatDateTime(typeof iso === "string" ? iso : text);
}

/**
 * AuditContainer: Fixed banking audit trailer container.
 * Displays maker-checker, authorization, timestamps, and revision details.
 * Supports "card" (enclosed card with header matching CBS form cards) and "inline" (default border-top).
 */
export function AuditContainer({
  audit,
  status,
  className,
  variant = "card",
}: AuditContainerProps) {
  const stamp = audit ?? {};
  // No stamp and no status given: nothing to show, never a status made up
  const shownStatus = status ?? (audit ? recordStatusOf(audit) : undefined);

  const rows = (
    <div className="flex flex-col gap-2 text-xs">
      {AUDIT_FIELD_SPECS.map(({ key, label, enrichText }) => {
        const displayValue = auditText(key, stamp, shownStatus) || "—";

        return (
          <FieldRow
            key={key}
            label={label}
            isViewMode
            viewDisplayValue={displayValue}
            enrichText={enrichText}
            inputClassName="w-full sm:max-w-md"
          >
            <span />
          </FieldRow>
        );
      })}
    </div>
  );

  if (variant === "inline") {
    return <div className={cn("pt-3 border-t border-border/40", className)}>{rows}</div>;
  }

  return (
    <div
      className={cn(
        "rounded border border-border/80 bg-card/60 shadow-2xs p-3 space-y-2.5",
        className,
      )}
    >
      <div className="flex items-center justify-between pb-1 border-b border-border/40">
        <span className="text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
          Audit Trail & Record Information
        </span>
      </div>
      {rows}
    </div>
  );
}
