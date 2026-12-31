import type { ModelConfigRecord } from "@/lib/data-schemas";
import type { CbsVersionedTable, StoredConfig } from "../types";
import { ACCOUNT } from "./ACCOUNT";
import { BRANCH } from "./BRANCH";
import { CONFIG_FORM } from "./CONFIG_FORM";
import { CONTROL } from "./CONTROL";
import { CUSTOMER } from "./CUSTOMER";
import { FUNDS_TRANSFER } from "./FUNDS_TRANSFER";
import { INQUIRY } from "./INQUIRY";
import { LOOKUP } from "./LOOKUP";
import { MENU } from "./MENU";
import { MENU_TREE } from "./MENU_TREE";
import { MODEL_DEFINITION } from "./MODEL_DEFINITION";
import { PASSWORD_RESET } from "./PASSWORD_RESET";
import { USER } from "./USER";
import { USER_MGT } from "./USER_MGT";
import { USERS } from "./USERS";

/**
 * SC_MODEL_CONFIG Database Table (PREFIX: SC, TABLE: MODEL_CONFIG)
 * Keyed by model. One file per model, named after its key with `_` for `.`. Keep the list in key
 * order: two people adding a model then rarely change the same line.
 */
export const SC_MODEL_CONFIG: Record<string, StoredConfig<ModelConfigRecord>> = {
  ACCOUNT,
  BRANCH,
  "FORM.SCHEMA": CONFIG_FORM,
  CONTROL,
  CUSTOMER,
  "FUNDS.TRANSFER": FUNDS_TRANSFER,
  "INQUIRY.SCHEMA": INQUIRY,
  LOOKUP,
  "MENU.ENTRY": MENU,
  "MENU.MGT": MENU_TREE,
  "MODEL.SCHEMA": MODEL_DEFINITION,
  "PASSWORD.RESET": PASSWORD_RESET,
  USER,
  "USER.MGT": USER_MGT,
  USERS,
};

/* -------------------------------------------------------------------------- */
/* Versioned CBS Table Associates (INAU, HIS, DEL)                            */
/* -------------------------------------------------------------------------- */

export const SC_MODEL_CONFIG_INAU: Record<string, StoredConfig<ModelConfigRecord>> = {};
export const SC_MODEL_CONFIG_HIS: Record<string, StoredConfig<ModelConfigRecord>[]> = {};
export const SC_MODEL_CONFIG_DEL: Record<string, StoredConfig<ModelConfigRecord>> = {};

export const SC_MODEL_CONFIG_TABLE: CbsVersionedTable<StoredConfig<ModelConfigRecord>> = {
  LIVE: SC_MODEL_CONFIG,
  INAU: SC_MODEL_CONFIG_INAU,
  HIS: SC_MODEL_CONFIG_HIS,
  DEL: SC_MODEL_CONFIG_DEL,
};
