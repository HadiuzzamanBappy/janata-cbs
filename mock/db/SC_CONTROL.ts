import type { ControlCommand } from "@/lib/data-schemas";
import type { CbsVersionedTable, StoredAuditData } from "./types";

export type RawControlRecord = ControlCommand & {
  auditData: StoredAuditData;
};

/* -------------------------------------------------------------------------- */
/* SC_CONTROL (Authorized Production Control Master)                          */
/* Strictly contains non-system business application controls                 */
/* (System administrative canvases are declared in catalog.ts)                */
/* Key is the canonical control record ID; inline recordId is omitted         */
/* -------------------------------------------------------------------------- */

export const SC_CONTROL: Record<string, RawControlRecord> = {
  ACCOUNT: {
    command: "ACCOUNT",
    title: "Account Master",
    aliases: ["AC"],
    controlAction: "SCREEN",
    controlType: "FORM",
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
  BRANCH: {
    command: "BRANCH",
    title: "Branch Management",
    aliases: ["BR"],
    controlAction: "SCREEN",
    controlType: "FORM",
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
  CONTROL: {
    command: "CONTROL",
    title: "Control Table Master",
    aliases: ["CMD"],
    controlAction: "SCREEN",
    controlType: "FORM",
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
  CUSTOMER: {
    command: "CUSTOMER",
    title: "Customer Master",
    aliases: ["CUST"],
    controlAction: "SCREEN",
    controlType: "FORM",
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
  "FUNDS.TRANSFER": {
    command: "FUNDS.TRANSFER",
    title: "Funds Transfer",
    aliases: ["FT"],
    controlAction: "SCREEN",
    controlType: "FORM",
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
  USER: {
    command: "USER",
    title: "User Management",
    aliases: ["USR"],
    controlAction: "SCREEN",
    controlType: "FORM",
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

export const SC_CONTROL_INAU: Record<string, RawControlRecord> = {};
export const SC_CONTROL_HIS: Record<string, RawControlRecord[]> = {};
export const SC_CONTROL_DEL: Record<string, RawControlRecord> = {};

export const SC_CONTROL_TABLE: CbsVersionedTable<RawControlRecord> = {
  LIVE: SC_CONTROL,
  INAU: SC_CONTROL_INAU,
  HIS: SC_CONTROL_HIS,
  DEL: SC_CONTROL_DEL,
};
