import type { ModelConfigRecord } from "@/lib/data-schemas";
import type { StoredConfig } from "../types";
import { AUDIT_DATA_COLUMN } from "./audit-data-column";

export const CONFIG_FORM: StoredConfig<ModelConfigRecord> = {
  _DEVBY: "System",
  _DEVDATE: "2026-10-17",
  DESCRIPTION: "Dynamic Form Layout Designer",
  PREFIX: "SC",
  TABLENAME: "FORM_CONFIG",
  USERDEFINEID: true,
  ACCESS: "G",
  READONLY: false,
  SEARCHABLE: true,
  ASSOCIATES: [{ UNA: "UNA", HIS: "HIS", DEL: "DEL" }],
  AUTHLEVEL: 1,
  SERVICEPATH: "default",
  IDDEF: [
    {
      IDPREFIX: "",
      SEQUENCELENGTH: "",
      SEQUENCERESET: false,
      SEQRESETPERIOD: "",
      IDPATTERN: "",
    },
  ],
  PROPERTIES: [
    {
      SN: "1",
      MODELNAME: "",
      NAME: "title",
      TYPE: "String",
      STRUCTURE: "S",
      LENGTH: 80,
      REQUIRED: true,
      PROP: [],
    },
    {
      SN: "2",
      MODELNAME: "",
      NAME: "description",
      TYPE: "String",
      STRUCTURE: "S",
      LENGTH: 150,
      REQUIRED: false,
      PROP: [],
    },
    {
      SN: "3",
      MODELNAME: "",
      NAME: "authNumber",
      TYPE: "Number",
      STRUCTURE: "S",
      LENGTH: 2,
      REQUIRED: false,
      PROP: [],
    },
    AUDIT_DATA_COLUMN,
  ],
  auditData: [
    {
      recordStatus: "",
      currNumber: 1,
      inputter: "SYSTEM",
      inputDateTime: "2026-10-17T00:00:00+06:00",
      inputChannel: "web-client",
      authorizer: "SYSTEM",
      authDateTime: "2026-10-17T00:05:00+06:00",
      authChannel: "web-client",
      verifiers: [],
      branchCode: "JB9999",
    },
  ],
};
