/**
 * Record statuses: the core's `RecordStatus` (stored in `auditData.recordStatus`), plus two the
 * app keeps for its screens: `NEW` (a record not saved yet) and `DEL` (deleted).
 */

/**
 * The status of a record:
 *  - LIVE (`""`): fully authorised, the live record. The core reads a null, blank or missing
 *    status as LIVE.
 *  - INAU: awaiting authorisation
 *  - VERF: undergoing one or more verification steps
 *  - IHLD: held, can't go through normal processing
 *  - HNAU: a historical record restored for lifecycle processing
 *  - REVE: reversal
 *  - NEW: the app's own, a record not saved yet
 *  - DEL: the app's own, deleted (the core has no deleted status), for screens only
 */
export const CbsRecordStatus = {
  LIVE: "",
  INAU: "INAU",
  VERF: "VERF",
  IHLD: "IHLD",
  HNAU: "HNAU",
  REVE: "REVE",
  NEW: "NEW",
  DEL: "DEL",
} as const;

export type CbsRecordStatus = (typeof CbsRecordStatus)[keyof typeof CbsRecordStatus];

/** The statuses the core sends (`RecordStatus`); `NEW` and `DEL` never come from it. */
export const CORE_RECORD_STATUSES = [
  CbsRecordStatus.LIVE,
  CbsRecordStatus.INAU,
  CbsRecordStatus.VERF,
  CbsRecordStatus.IHLD,
  CbsRecordStatus.HNAU,
  CbsRecordStatus.REVE,
] as const;

/** The core's pending (unauthorized) statuses: such a copy is never served from the cache. */
export const PENDING_RECORD_STATUSES: readonly CbsRecordStatus[] = [
  CbsRecordStatus.INAU,
  CbsRecordStatus.VERF,
  CbsRecordStatus.IHLD,
  CbsRecordStatus.HNAU,
];

interface CbsRecordStatusDefinition {
  readonly code: CbsRecordStatus;
  /** The core's name for the status (`LIVE` for `""`), shown wherever a status is named */
  readonly name: string;
  readonly label: string;
}

/** The name and label of each status; the audit panel lists them as its status legend. */
export const CBS_RECORD_STATUS_DEFINITIONS = {
  [CbsRecordStatus.LIVE]: { code: CbsRecordStatus.LIVE, name: "LIVE", label: "Authorized" },
  [CbsRecordStatus.INAU]: { code: CbsRecordStatus.INAU, name: "INAU", label: "Pending Approval" },
  [CbsRecordStatus.VERF]: { code: CbsRecordStatus.VERF, name: "VERF", label: "In Verification" },
  [CbsRecordStatus.IHLD]: { code: CbsRecordStatus.IHLD, name: "IHLD", label: "Held" },
  [CbsRecordStatus.HNAU]: { code: CbsRecordStatus.HNAU, name: "HNAU", label: "History Restored" },
  [CbsRecordStatus.REVE]: { code: CbsRecordStatus.REVE, name: "REVE", label: "Reversed" },
  [CbsRecordStatus.NEW]: { code: CbsRecordStatus.NEW, name: "NEW", label: "New Draft" },
  [CbsRecordStatus.DEL]: { code: CbsRecordStatus.DEL, name: "DEL", label: "Deleted" },
} as const satisfies Record<CbsRecordStatus, CbsRecordStatusDefinition>;

/** The name a status is shown by (`LIVE` for `""`); an unknown value as it is. */
export function recordStatusName(status: string): string {
  return (
    (CBS_RECORD_STATUS_DEFINITIONS as Record<string, CbsRecordStatusDefinition>)[status]?.name ??
    status
  );
}
