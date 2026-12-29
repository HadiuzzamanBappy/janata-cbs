import type { ModelConfigRecord } from "@/lib/data-schemas";
import type { StoredConfig } from "../types";
import { AUDIT_DATA_COLUMN } from "./audit-data-column";

export const MENU_TREE: StoredConfig<ModelConfigRecord> = {
  _DEVBY: "System",
  _DEVDATE: "2025-09-04",
  DESCRIPTION: "Menu Tree",
  PREFIX: "SC",
  TABLENAME: "MENU_TREE",
  USERDEFINEID: true,
  ACCESS: "G",
  READONLY: false,
  SEARCHABLE: false,
  ASSOCIATES: [{ UNA: "UNA", HIS: "HIS", DEL: "DEL" }],
  AUTHLEVEL: 0,
  SERVICEPATH: "default",
  IDDEF: [
    {
      IDPREFIX: "SC",
      SEQUENCELENGTH: "",
      SEQUENCERESET: false,
      SEQRESETPERIOD: "",
      IDPATTERN: "",
    },
  ],
  PROPERTIES: [
    {
      SN: "1",
      NAME: "treeDescription",
      TYPE: "String",
      STRUCTURE: "S",
      LENGTH: 100,
      REQUIRED: true,
      MODELNAME: "",
      PROP: [],
    },
    {
      SN: "2",
      NAME: "isActive",
      TYPE: "Boolean",
      STRUCTURE: "S",
      LENGTH: 1,
      REQUIRED: false,
      MODELNAME: "",
      PROP: [],
    },
    {
      SN: "3",
      NAME: "menuTree",
      TYPE: "Array",
      STRUCTURE: "M",
      LENGTH: 0,
      REQUIRED: true,
      MODELNAME: "",
      PROP: [],
    },
    AUDIT_DATA_COLUMN,
  ],
  auditData: [
    {
      recordStatus: "",
      currNumber: 5,
      inputter: "SYSUSER",
      inputDateTime: "2026-08-12T10:36:40+06:00",
      inputChannel: "web-client",
      authorizer: "SYSUSER",
      authDateTime: "2026-08-12T10:36:51+06:00",
      authChannel: "web-client",
      verifiers: [],
      branchCode: "JB9999",
    },
  ],
};
