import type { StoredFormConfigRecord } from "@/lib/data-schemas";
import type { StoredConfig } from "../types";

export const PASSWORD_RESET_NEW: StoredConfig<StoredFormConfigRecord> = {
  title: "Password Reset Request",
  description:
    "Request a password reset for one or more operators; the core issues the new password",
  authNumber: 1,
  frmElements: {
    layout: "horizontal",
    density: "compact",
    elements: [
      {
        id: "sec_reset",
        title: "Operators",
        containerType: "card",
        columns: 1,
        fields: [
          {
            SN: "1",
            NAME: "passReset",
            LABEL: "Reset For",
            TYPE: "Array",
            STRUCTURE: "M",
            LENGTH: 0,
            WIDTH: "full",
            REQUIRED: true,
            PROP: [
              {
                SN: "1_1",
                NAME: "userId",
                LABEL: "User ID",
                TYPE: "String",
                STRUCTURE: "S",
                LENGTH: 20,
                REQUIRED: true,
                TRANSFORM: "uppercase",
              },
              {
                SN: "1_6",
                NAME: "userType",
                LABEL: "User Type",
                TYPE: "String",
                STRUCTURE: "S",
                LENGTH: 3,
                WIDGET: "select",
                PARAMETER: {
                  type: "O",
                  data: [
                    {
                      code: "EMP",
                      label: "Employee",
                    },
                  ],
                },
                DEFAULTVALUE: "EMP",
              },
              {
                SN: "1_3",
                NAME: "dateOfBirth",
                LABEL: "Date of Birth",
                TYPE: "Date",
                STRUCTURE: "S",
                LENGTH: 11,
                REQUIRED: true,
                DATE_CONFIG: {
                  maxDateOffset: 0,
                },
                ENRICHTEXT: "Checked against the user's record",
              },
              {
                SN: "1_4",
                NAME: "phone",
                LABEL: "Mobile",
                TYPE: "String",
                STRUCTURE: "S",
                LENGTH: 17,
                VALIDATION: {
                  matches: "^01[3-9]\\d{8}$",
                  message: "Enter an 11-digit mobile number (01XXXXXXXXX)",
                },
              },
              {
                SN: "1_5",
                NAME: "email",
                LABEL: "Email",
                TYPE: "String",
                STRUCTURE: "S",
                LENGTH: 50,
                WIDTH: "lg",
                TRANSFORM: "lowercase",
                VALIDATION: {
                  matches: "^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$",
                  message: "Enter a valid email address",
                },
              },
            ],
          },
        ],
      },
    ],
  },
  auditData: [
    {
      recordStatus: "",
      currNumber: 1,
      inputter: "SYSADMIN",
      inputDateTime: "2026-11-22T10:00:00+06:00",
      inputChannel: "web-client",
      authorizer: "SUPV01",
      authDateTime: "2026-11-22T10:05:00+06:00",
      authChannel: "web-client",
      verifiers: [],
      branchCode: "JB9999",
    },
  ],
};
