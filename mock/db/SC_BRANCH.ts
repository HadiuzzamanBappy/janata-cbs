import type { CbsVersionedTable, StoredAuditData } from "./types";

export interface BranchRecord {
  branchTitle: string;
  branchType?: string;
  branchContact?: Array<{
    addressLine?: string | null;
    email?: string | null;
    phone?: string | null;
  }>;
  openDate?: string;
  branchOpenDate?: string;
  branchAddress?: string;
  currTxnDate?: string;
  isActive?: boolean;
  bbCode?: string;
  divCode?: string;
  areaCode?: string;
  gradeCode?: string;
  countryCode?: string;
  routingNumber?: string;
  swiftCode?: string;
  parentBranch?: string;
  auditData?: StoredAuditData;
}

/**
 * SC_BRANCH Database Table (PREFIX: SC, TABLE: BRANCH)
 * Holds Core Banking Branch Master records.
 */
export const SC_BRANCH: Record<string, BranchRecord> = {
  JB0001: {
    auditData: [
      {
        recordStatus: "",
        currNumber: 1,
        inputter: "SYSTEM",
        inputDateTime: "2025-01-01T10:00:00+06:00",
        inputChannel: "web-client",
        authorizer: "SYSTEM",
        authDateTime: "2025-01-01T10:05:00+06:00",
        authChannel: "web-client",
        verifiers: [],
        branchCode: "JB9999",
      },
    ],
    branchTitle: "IMAMGONJ CORPORATE  ",
    branchType: "BR",
    branchContact: [
      {
        addressLine: "",
        email: "",
        phone: "",
      },
    ],
    openDate: "20250101",
    isActive: true,
    bbCode: "0373",
    divCode: "7001",
    areaCode: "5035",
    gradeCode: "01",
    countryCode: "BD",
    routingNumber: "135272837",
    swiftCode: "JANBBDDHIMA ",
    parentBranch: "",
  },
  JB0002: {
    auditData: [
      {
        recordStatus: "",
        currNumber: 1,
        inputter: "SYSTEM",
        inputDateTime: "2025-01-01T10:00:00+06:00",
        inputChannel: "web-client",
        authorizer: "SYSTEM",
        authDateTime: "2025-01-01T10:05:00+06:00",
        authChannel: "web-client",
        verifiers: [],
        branchCode: "JB9999",
      },
    ],
    branchTitle: "LALDIGHI EAST CORP. ",
    branchType: "BR",
    branchContact: [
      {
        addressLine: "",
        email: "",
        phone: "",
      },
    ],
    openDate: "20250101",
    isActive: true,
    bbCode: "0083",
    divCode: "7003",
    areaCode: "5020",
    gradeCode: "01",
    countryCode: "BD",
    routingNumber: "135154542",
    swiftCode: "JANBBDDHLDE ",
    parentBranch: "",
  },
  JB0003: {
    auditData: [
      {
        recordStatus: "",
        currNumber: 1,
        inputter: "SYSTEM",
        inputDateTime: "2025-01-01T10:00:00+06:00",
        inputChannel: "web-client",
        authorizer: "SYSTEM",
        authDateTime: "2025-01-01T10:05:00+06:00",
        authChannel: "web-client",
        verifiers: [],
        branchCode: "JB9999",
      },
    ],
    branchTitle: "NETAIGONJ CORP.  ",
    branchType: "BR",
    branchContact: [
      {
        addressLine: "",
        email: "",
        phone: "",
      },
    ],
    openDate: "20250101",
    isActive: true,
    bbCode: "0570",
    divCode: "7001",
    areaCode: "5025",
    gradeCode: "02",
    countryCode: "BD",
    routingNumber: "135671270",
    swiftCode: "JANBBDDHNGN ",
    parentBranch: "",
  },
  JB0004: {
    auditData: [
      {
        recordStatus: "",
        currNumber: 1,
        inputter: "SYSTEM",
        inputDateTime: "2025-01-01T10:00:00+06:00",
        inputChannel: "web-client",
        authorizer: "SYSTEM",
        authDateTime: "2025-01-01T10:05:00+06:00",
        authChannel: "web-client",
        verifiers: [],
        branchCode: "JB9999",
      },
    ],
    branchTitle: "KHULNA CORP. ",
    branchType: "BR",
    branchContact: [
      {
        addressLine: "",
        email: "",
        phone: "",
      },
    ],
    openDate: "20250101",
    isActive: true,
    bbCode: "0794",
    divCode: "7004",
    areaCode: "5073",
    gradeCode: "01",
    countryCode: "BD",
    routingNumber: "135471759",
    swiftCode: "JANBBDDHKDA ",
    parentBranch: "",
  },
  JB0005: {
    auditData: [
      {
        recordStatus: "",
        currNumber: 1,
        inputter: "SYSTEM",
        inputDateTime: "2025-01-01T10:00:00+06:00",
        inputChannel: "web-client",
        authorizer: "SYSTEM",
        authDateTime: "2025-01-01T10:05:00+06:00",
        authChannel: "web-client",
        verifiers: [],
        branchCode: "JB9999",
      },
    ],
    branchTitle: "RAMNA CORP.  ",
    branchType: "BR",
    branchContact: [
      {
        addressLine: "",
        email: "",
        phone: "",
      },
    ],
    openDate: "20250101",
    isActive: true,
    bbCode: "0407",
    divCode: "7002",
    areaCode: "5057",
    gradeCode: "01",
    countryCode: "BD",
    routingNumber: "135275713",
    swiftCode: "JANBBDDHJRD ",
    parentBranch: "",
  },
};

/* -------------------------------------------------------------------------- */
/* Versioned CBS Table Associates (INAU, HIS, DEL)                            */
/* -------------------------------------------------------------------------- */

export const SC_BRANCH_INAU: Record<string, BranchRecord> = {};
export const SC_BRANCH_HIS: Record<string, BranchRecord[]> = {};
export const SC_BRANCH_DEL: Record<string, BranchRecord> = {};

export const SC_BRANCH_TABLE: CbsVersionedTable<BranchRecord> = {
  LIVE: SC_BRANCH,
  INAU: SC_BRANCH_INAU,
  HIS: SC_BRANCH_HIS,
  DEL: SC_BRANCH_DEL,
};
