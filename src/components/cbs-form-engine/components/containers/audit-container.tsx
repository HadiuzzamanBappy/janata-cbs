/**
 * @fileoverview Fixed banking audit trailer container for CBS dynamic forms.
 * Displays every field of the core's audit stamp (status, revision, branch, maker, checker,
 * auditor, deleter and verifiers) using standard FieldRow components.
 *
 * @module form-engine/containers/audit-container
 */

"use client";

import { cn, formatDateTime, toIsoDateTime } from "@/lib/core-utils";
import { type AuditStamp, type AuditVerifier, recordStatusOf } from "@/lib/data-schemas";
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
interface AuditFieldSpec<K extends string> {
  key: K;
  label: string;
  enrichText: string;
  /** A time, shown in bank time */
  isTime?: boolean;
}

/** The stamp's single values; `verifiers`, a list, has its own rows. */
type AuditFieldKey = Exclude<keyof AuditStamp, "verifiers">;

const RECORD_STATUS_LEGEND = Object.values(CBS_RECORD_STATUS_DEFINITIONS)
  .filter((def) => def.code !== CbsRecordStatus.NEW)
  .map((def) => `${def.name} = ${def.label}`)
  .join(", ");

const AUDIT_FIELD_SPECS: readonly AuditFieldSpec<AuditFieldKey>[] = [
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
    key: "department",
    label: "Department",
    enrichText: "Department this record belongs to.",
  },
  {
    key: "orgUnit",
    label: "Org Unit",
    enrichText: "Organisational unit this record belongs to.",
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
    isTime: true,
  },
  {
    key: "inputChannel",
    label: "Input Channel",
    enrichText: "Channel the maker submitted the record through.",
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
    isTime: true,
  },
  {
    key: "authChannel",
    label: "Authorizer Channel",
    enrichText: "Channel the checker authorized the record through.",
  },
  {
    key: "auditor",
    label: "Auditor",
    enrichText: "User ID of the auditor who reviewed the record.",
  },
  {
    key: "auditDateTime",
    label: "Audit Time",
    enrichText: "Server timestamp when the auditor reviewed the record.",
    isTime: true,
  },
  {
    key: "auditChannel",
    label: "Audit Channel",
    enrichText: "Channel the auditor reviewed the record through.",
  },
  {
    key: "deletedBy",
    label: "Deleted By",
    enrichText: "User ID of the user who deleted the record.",
  },
  {
    key: "deleteDateTime",
    label: "Delete Time",
    enrichText: "Server timestamp when the record was deleted.",
    isTime: true,
  },
  {
    key: "deleteChannel",
    label: "Delete Channel",
    enrichText: "Channel the record was deleted through.",
  },
];

/** The rows of each verification step, numbered when there are several. */
const VERIFIER_FIELD_SPECS: readonly AuditFieldSpec<keyof AuditVerifier>[] = [
  {
    key: "verifier",
    label: "Verifier",
    enrichText: "User ID of the user who completed this verification step.",
  },
  {
    key: "verifiedDateTime",
    label: "Verified Time",
    enrichText: "Server timestamp when this verification step was completed.",
    isTime: true,
  },
  {
    key: "verificationChannel",
    label: "Verifier Channel",
    enrichText: "Channel this verification step was completed through.",
  },
];

/** A value as text: a time in bank time (with or without an offset), else as sent. */
function auditText(raw: string | number | undefined, isTime = false): string {
  const text = raw === undefined ? "" : String(raw).trim();
  if (!isTime) return text;
  const iso = toIsoDateTime(text);
  return formatDateTime(typeof iso === "string" ? iso : text);
}

function AuditRow({
  label,
  enrichText,
  value,
  index,
}: {
  label: string;
  enrichText: string;
  value: string;
  index?: number;
}) {
  return (
    <FieldRow
      label={label}
      indexSuffix={index}
      isViewMode
      viewDisplayValue={value || "—"}
      enrichText={enrichText}
      inputClassName="w-full sm:max-w-md"
    >
      <span />
    </FieldRow>
  );
}

/**
 * AuditContainer: Fixed banking audit trailer container.
 * Displays every field the core stamps on a record, "—" for one it didn't send.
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
  const verifiers: readonly AuditVerifier[] = stamp.verifiers?.length ? stamp.verifiers : [{}];

  const rows = (
    <div className="flex flex-col gap-2 text-xs">
      {AUDIT_FIELD_SPECS.map(({ key, label, enrichText, isTime }) => (
        <AuditRow
          key={key}
          label={label}
          enrichText={enrichText}
          value={
            key === "recordStatus"
              ? shownStatus === undefined
                ? ""
                : recordStatusName(shownStatus)
              : auditText(stamp[key], isTime)
          }
        />
      ))}
      {verifiers.flatMap((step, idx) =>
        VERIFIER_FIELD_SPECS.map(({ key, label, enrichText, isTime }) => (
          <AuditRow
            key={`${key}.${idx + 1}`}
            label={label}
            enrichText={enrichText}
            index={verifiers.length > 1 ? idx + 1 : undefined}
            value={auditText(step[key], isTime)}
          />
        )),
      )}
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
