import type { CbsVersionedTable } from "./types";

export type AccountRecord = Record<string, unknown>;

/**
 * AC_ACCOUNT Database Table (PREFIX: AC, TABLE: ACCOUNT)
 * Stores core retail and corporate banking accounts.
 */
export const AC_ACCOUNT: Record<string, AccountRecord> = {
  AC1001: {
    accountType: "SAVINGS",
    accountTitle: "MD. KAMRUL HASAN - RETAIL SAVINGS",
    customerId: "CUST1001",
    currency: "BDT",
    status: "ACTIVE",
    openingDate: "2024-01-15",
    balance: 125000,
    initialDeposit: 5000,
    interestRate: 7.5,
    operatingMode: "SINGLE",
    enableChequeBook: true,
    enableDebitCard: true,
    enableSmsAlerts: true,
    street: "Road 12, House 45",
    city: "Dhaka",
    postalCode: "1212",
    presentAddress: [
      {
        street: "Road 12, House 45",
        city: "Dhaka",
        postalCode: "1212",
      },
    ],
    pepStatus: "NO",
    taxExempt: false,
    specialInstructions:
      "Standard retail savings account with biometric verification completed. Cheque book issued via branch mandate.",
    branchCode: "JB1001",
    auditData: [
      {
        recordStatus: "",
        currNumber: 2,
        inputter: "SYSADMIN",
        inputDateTime: "2024-06-15T11:30:00+06:00",
        inputChannel: "web-client",
        authorizer: "SUPV01",
        authDateTime: "2024-06-15T11:45:00+06:00",
        authChannel: "web-client",
        verifiers: [],
        branchCode: "JB1001",
      },
    ],
  },
  AC1002: {
    accountType: "CURRENT",
    accountTitle: "NUSRAT JAHAN - COMMERCIAL TRADE",
    customerId: "CUST1002",
    currency: "BDT",
    status: "ACTIVE",
    openingDate: "2024-02-20",
    balance: 450000,
    initialDeposit: 25000,
    interestRate: 0.0,
    operatingMode: "JOINT",
    enableChequeBook: true,
    enableDebitCard: true,
    enableSmsAlerts: true,
    street: "Gulshan Avenue 10, Suite 4B",
    city: "Dhaka",
    postalCode: "1212",
    presentAddress: [
      {
        street: "Gulshan Avenue 10, Suite 4B",
        city: "Dhaka",
        postalCode: "1212",
      },
    ],
    pepStatus: "NO",
    taxExempt: true,
    specialInstructions:
      "Commercial trade account with dual signatory requirement. Tax exemption certificate verified and archived.",
    branchCode: "JB1001",
    auditData: [
      {
        recordStatus: "",
        currNumber: 1,
        inputter: "SYSADMIN",
        inputDateTime: "2024-02-20T10:00:00+06:00",
        inputChannel: "web-client",
        authorizer: "SUPV01",
        authDateTime: "2024-02-20T10:05:00+06:00",
        authChannel: "web-client",
        verifiers: [],
        branchCode: "JB1001",
      },
    ],
  },
  AC1003: {
    accountType: "SAVINGS",
    accountTitle: "MD. KAMRUL HASAN - FC REMITTANCE",
    customerId: "CUST1001",
    currency: "USD",
    status: "ACTIVE",
    openingDate: "2024-03-10",
    balance: 15400,
    initialDeposit: 1000,
    interestRate: 4.25,
    operatingMode: "SINGLE",
    enableChequeBook: false,
    enableDebitCard: true,
    enableSmsAlerts: true,
    street: "Agrabad Commercial Area 14",
    city: "Chittagong",
    postalCode: "4000",
    presentAddress: [
      {
        street: "Agrabad Commercial Area 14",
        city: "Chittagong",
        postalCode: "4000",
      },
    ],
    pepStatus: "NO",
    taxExempt: false,
    specialInstructions:
      "Foreign currency remittance account. Non-resident Bangladeshi remit mandate.",
    branchCode: "JB9999",
    auditData: [
      {
        recordStatus: "",
        currNumber: 1,
        inputter: "SYSADMIN",
        inputDateTime: "2024-03-10T10:00:00+06:00",
        inputChannel: "web-client",
        authorizer: "SUPV01",
        authDateTime: "2024-03-10T10:05:00+06:00",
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

export const AC_ACCOUNT_INAU: Record<string, AccountRecord> = {
  AC1004: {
    accountType: "SAVINGS",
    accountTitle: "TASNIM AHMED - STUDENT SAVINGS",
    customerId: "CUST1002",
    currency: "BDT",
    status: "PENDING_AUTH",
    openingDate: "2026-11-15",
    balance: 5000,
    initialDeposit: 5000,
    interestRate: 6.0,
    operatingMode: "SINGLE",
    enableChequeBook: true,
    enableDebitCard: true,
    enableSmsAlerts: true,
    street: "House 12, Road 4, Banani",
    city: "Dhaka",
    postalCode: "1213",
    specialInstructions: "Student savings account opening awaiting checker approval.",
    branchCode: "JB1001",
    auditData: [
      {
        recordStatus: "INAU",
        currNumber: 1,
        inputter: "ZZ_MAKER",
        inputDateTime: "2026-11-15T14:00:00+06:00",
        inputChannel: "web-client",
        verifiers: [],
        branchCode: "JB1001",
      },
    ],
  },
};
export const AC_ACCOUNT_HIS: Record<string, AccountRecord[]> = {
  AC1001: [
    {
      accountType: "SAVINGS",
      accountTitle: "MD. KAMRUL HASAN - RETAIL SAVINGS",
      customerId: "CUST1001",
      currency: "BDT",
      status: "ACTIVE",
      openingDate: "2024-01-15",
      balance: 5000,
      initialDeposit: 5000,
      interestRate: 7.0,
      operatingMode: "SINGLE",
      enableChequeBook: false,
      enableDebitCard: true,
      enableSmsAlerts: false,
      street: "Road 10, House 20",
      city: "Dhaka",
      postalCode: "1212",
      pepStatus: "NO",
      taxExempt: false,
      specialInstructions: "Initial account opening at branch desk.",
      branchCode: "JB1001",
      auditData: [
        {
          recordStatus: "",
          currNumber: 1,
          inputter: "SYSADMIN",
          inputDateTime: "2024-01-15T10:00:00+06:00",
          inputChannel: "web-client",
          authorizer: "SUPV01",
          authDateTime: "2024-01-15T10:05:00+06:00",
          authChannel: "web-client",
          verifiers: [],
          branchCode: "JB1001",
        },
      ],
    },
  ],
};

export const AC_ACCOUNT_DEL: Record<string, AccountRecord> = {
  AC1099: {
    accountType: "CURRENT",
    accountTitle: "DELTA COMMODITIES LTD - ESCROW",
    customerId: "CUST1002",
    currency: "BDT",
    status: "CLOSED",
    openingDate: "2023-05-10",
    balance: 0,
    initialDeposit: 50000,
    interestRate: 0.0,
    operatingMode: "JOINT",
    enableChequeBook: false,
    enableDebitCard: false,
    enableSmsAlerts: false,
    street: "Gulshan Avenue 10, Suite 4B",
    city: "Dhaka",
    postalCode: "1212",
    pepStatus: "NO",
    taxExempt: false,
    specialInstructions: "Account closed and reversed per board liquidation mandate.",
    branchCode: "JB1001",
    auditData: [
      {
        recordStatus: "",
        currNumber: 2,
        inputter: "ZZ_MAKER",
        inputDateTime: "2024-06-01T12:00:00+06:00",
        inputChannel: "web-client",
        authorizer: "CHECKER01",
        authDateTime: "2024-06-01T12:15:00+06:00",
        authChannel: "web-client",
        verifiers: [],
        branchCode: "JB1001",
      },
    ],
  },
};

export const AC_ACCOUNT_TABLE: CbsVersionedTable<AccountRecord> = {
  LIVE: AC_ACCOUNT,
  INAU: AC_ACCOUNT_INAU,
  HIS: AC_ACCOUNT_HIS,
  DEL: AC_ACCOUNT_DEL,
};
