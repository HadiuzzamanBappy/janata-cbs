import type { StoredFormConfigRecord } from "@/lib/data-schemas";
import type { StoredConfig } from "../types";

export const USER_1_0_0: StoredConfig<StoredFormConfigRecord> = {
  title: "User Management Registration Form",
  description: "Standard operator creation and credential provisioning form",
  authNumber: 1.0,
  frmElements: {
    elements: [
      {
        id: "sec_user_identity",
        title: "User Identity",
        containerType: "card",
        columns: 2,
        fields: [
          {
            SN: "1",
            NAME: "userId",
            LABEL: "User Signon ID",
            TYPE: "String",
            WIDGET: "text",
            LENGTH: 20,
            STRUCTURE: "S",
            REQUIRED: true,
            WIDTH: "md",
            TRANSFORM: "uppercase",
          },
          {
            SN: "2",
            NAME: "fullName",
            LABEL: "Full Name",
            TYPE: "String",
            WIDGET: "text",
            LENGTH: 100,
            STRUCTURE: "S",
            REQUIRED: true,
            WIDTH: "xl",
          },
        ],
      },
    ],
  },
  auditData: [
    {
      recordStatus: "",
      currNumber: 1,
      inputter: "CBS.ADMIN",
      inputDateTime: "2026-10-13T01:25:00+06:00",
      inputChannel: "web-client",
      authorizer: "CBS.MANAGER",
      authDateTime: "2026-10-13T01:26:00+06:00",
      authChannel: "web-client",
      verifiers: [],
      branchCode: "0001",
    },
  ],
};
