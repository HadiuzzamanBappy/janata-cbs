/**
 * Record statuses: `NEW` is set by the app before the first save, the rest come from the core.
 */

/**
 * The status of a record:
 *  - NEW: a new record, not saved yet
 *  - UA:  saved, waiting for a checker to authorize it
 *  - AU:  authorized, the live record
 *  - HLD: held, a draft saved to finish later
 *  - REV: reversed
 *  - DEL: deleted (only an unauthorized record can be)
 */
export const CbsRecordStatus = {
  NEW: "NEW",
  UA: "UA",
  AU: "AU",
  HLD: "HLD",
  REV: "REV",
  DEL: "DEL",
} as const;

export type CbsRecordStatus = (typeof CbsRecordStatus)[keyof typeof CbsRecordStatus];
export const CBS_RECORD_STATUSES = Object.values(CbsRecordStatus);

interface CbsRecordStatusDefinition {
  readonly code: CbsRecordStatus;
  readonly label: string;
}

/** The label for each status; the audit panel lists them as its status legend. */
export const CBS_RECORD_STATUS_DEFINITIONS = {
  [CbsRecordStatus.NEW]: { code: CbsRecordStatus.NEW, label: "New Draft" },
  [CbsRecordStatus.UA]: { code: CbsRecordStatus.UA, label: "Pending Approval" },
  [CbsRecordStatus.AU]: { code: CbsRecordStatus.AU, label: "Authorized" },
  [CbsRecordStatus.HLD]: { code: CbsRecordStatus.HLD, label: "Held" },
  [CbsRecordStatus.REV]: { code: CbsRecordStatus.REV, label: "Reversed" },
  [CbsRecordStatus.DEL]: { code: CbsRecordStatus.DEL, label: "Deleted" },
} as const satisfies Record<CbsRecordStatus, CbsRecordStatusDefinition>;
