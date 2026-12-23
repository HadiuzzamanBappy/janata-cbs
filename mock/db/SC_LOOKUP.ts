import type { CbsVersionedTable, StoredAuditData } from "./types";

export interface LookupItem {
  itemCode: string;
  itemLabel: string;
  isActive: boolean;
}

export interface LookupRecord {
  itemArray: LookupItem[];
  auditData?: StoredAuditData;
}

/**
 * SC_LOOKUP Database Table (PREFIX: SC, TABLE: LOOKUP)
 * Centralized banking lookup repository for multi-category dropdown codes.
 */
export const SC_LOOKUP: Record<string, LookupRecord> = {
  GENDER: {
    auditData: [
      {
        recordStatus: "",
        currNumber: 2,
        inputter: "SYSADMIN",
        inputDateTime: "2026-11-23T08:17:17+06:00",
        inputChannel: "web-client",
        authorizer: "SYSADMIN",
        authDateTime: "2026-11-23T08:17:42+06:00",
        authChannel: "web-client",
        verifiers: [],
        branchCode: "JB9999",
      },
    ],
    itemArray: [
      {
        itemCode: "M",
        itemLabel: "MALE",
        isActive: true,
      },
      {
        itemCode: "F",
        itemLabel: "FEMALE",
        isActive: true,
      },
      {
        itemCode: "T",
        itemLabel: "THIRD GENDER",
        isActive: true,
      },
    ],
  },
};

export const SC_LOOKUP_INAU: Record<string, LookupRecord> = {};
export const SC_LOOKUP_HIS: Record<string, LookupRecord[]> = {};
export const SC_LOOKUP_DEL: Record<string, LookupRecord> = {};

export const SC_LOOKUP_TABLE: CbsVersionedTable<LookupRecord> = {
  LIVE: SC_LOOKUP,
  INAU: SC_LOOKUP_INAU,
  HIS: SC_LOOKUP_HIS,
  DEL: SC_LOOKUP_DEL,
};
