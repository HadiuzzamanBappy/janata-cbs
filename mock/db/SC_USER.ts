import type { CbsVersionedTable, StoredAuditData } from "./types";

/**
 * UserRecord: The canonical database table schema for SC_USER (matching SC_MODEL_CONFIG USER).
 * accessibility is stored as a clean array of string capability codes.
 */
export interface UserRecord {
  userId: string;
  fullName: string;
  userRole: string[];
  accessibility: string[];
  branchCode: string;
  branchName: string;
  commandLine: boolean;
  initLogin?: boolean;
  userStatus: number;
  password?: string;
  auditData?: StoredAuditData;
}

/**
 * SC_USER Table Master (PREFIX: SC, TABLE: USER)
 * Holds static database table records for operators/users.
 * Key is the canonical username / operator ID (entry ID).
 */
export const SC_USER: Record<string, UserRecord> = {
  ZZ028459: {
    userId: "ZZ0284590",
    fullName: "MD. HADIUZZAMAN BAPPY",
    accessibility: ["R", "I", "D", "A", "S", "H", "L"],
    userRole: ["ADMIN"],
    commandLine: true,
    initLogin: false,
    branchName: "CENTRAL OFFICE, HO, DHAKA",
    branchCode: "JB9999",
    userStatus: 1,
    password: "password123",
    auditData: [
      {
        recordStatus: "",
        currNumber: 1,
        inputter: "SYSTEM",
        inputDateTime: "2026-01-01T00:00:00+06:00",
        inputChannel: "web-client",
        authorizer: "SYSTEM",
        authDateTime: "2026-01-01T00:05:00+06:00",
        authChannel: "web-client",
        verifiers: [],
        branchCode: "JB9999",
      },
    ],
  },
  CK028459: {
    userId: "CK0284590",
    fullName: "Branch Supervisor (Checker)",
    accessibility: ["R", "A", "S", "L"],
    userRole: ["USER"],
    commandLine: true,
    initLogin: true,
    branchName: "CENTRAL OFFICE, HO, DHAKA",
    branchCode: "JB9999",
    userStatus: 1,
    password: "password123",
    auditData: [
      {
        recordStatus: "",
        currNumber: 1,
        inputter: "SYSTEM",
        inputDateTime: "2026-01-01T00:00:00+06:00",
        inputChannel: "web-client",
        authorizer: "SYSTEM",
        authDateTime: "2026-01-01T00:05:00+06:00",
        authChannel: "web-client",
        verifiers: [],
        branchCode: "JB9999",
      },
    ],
  },
  AD028459: {
    userId: "AD0284590",
    fullName: "System Administrator",
    accessibility: ["R", "I", "D", "A", "S", "H", "L"],
    userRole: ["ADMIN"],
    commandLine: true,
    initLogin: false,
    branchName: "CENTRAL OFFICE, HO, DHAKA",
    branchCode: "JB9999",
    userStatus: 1,
    password: "password123",
    auditData: [
      {
        recordStatus: "",
        currNumber: 1,
        inputter: "SYSTEM",
        inputDateTime: "2026-01-01T00:00:00+06:00",
        inputChannel: "web-client",
        authorizer: "SYSTEM",
        authDateTime: "2026-01-01T00:05:00+06:00",
        authChannel: "web-client",
        verifiers: [],
        branchCode: "JB9999",
      },
    ],
  },
  ST028459: {
    userId: "ST0284590",
    fullName: "New Staff Member (Requires Password Reset)",
    accessibility: ["R", "S"],
    userRole: ["USER"],
    commandLine: false,
    initLogin: true,
    branchName: "Gulshan Branch",
    branchCode: "JB1002",
    userStatus: 1,
    password: "password123",
    auditData: [
      {
        recordStatus: "",
        currNumber: 1,
        inputter: "SYSTEM",
        inputDateTime: "2026-01-01T00:00:00+06:00",
        inputChannel: "web-client",
        authorizer: "SYSTEM",
        authDateTime: "2026-01-01T00:05:00+06:00",
        authChannel: "web-client",
        verifiers: [],
        branchCode: "JB9999",
      },
    ],
  },
};

/* -------------------------------------------------------------------------- */
/* Versioned CBS Table Associates (INAU, HIS, DEL)                            */
/* -------------------------------------------------------------------------- */

export const SC_USER_INAU: Record<string, UserRecord> = {};
export const SC_USER_HIS: Record<string, UserRecord[]> = {};
export const SC_USER_DEL: Record<string, UserRecord> = {};

export const SC_USER_TABLE: CbsVersionedTable<UserRecord> = {
  LIVE: SC_USER,
  INAU: SC_USER_INAU,
  HIS: SC_USER_HIS,
  DEL: SC_USER_DEL,
};
