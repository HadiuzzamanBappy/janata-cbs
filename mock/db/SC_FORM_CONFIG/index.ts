import type { StoredFormConfigRecord } from "@/lib/data-schemas";
import type { CbsVersionedTable, StoredConfig } from "../types";
import { ACCOUNT } from "./ACCOUNT";
import { BRANCH } from "./BRANCH";
import { CUSTOMER } from "./CUSTOMER";
import { CUSTOMER_CORPORATE } from "./CUSTOMER_CORPORATE";
import { CUSTOMER_GENERAL } from "./CUSTOMER_GENERAL";
import { CUSTOMER_GOVERNMENT } from "./CUSTOMER_GOVERNMENT";
import { CUSTOMER_STAFF } from "./CUSTOMER_STAFF";
import { FUNDS_TRANSFER } from "./FUNDS_TRANSFER";
import { PASSWORD_RESET_NEW } from "./PASSWORD_RESET_NEW";
import { USER_1_0_0 } from "./USER_1_0_0";
import { USER_MGT_AMEND } from "./USER_MGT_AMEND";
import { USER_MGT_CLOSE } from "./USER_MGT_CLOSE";
import { USER_MGT_NEWREQ } from "./USER_MGT_NEWREQ";
import { USER_MGT_TRANSFER } from "./USER_MGT_TRANSFER";
import { USERS } from "./USERS";
import { USERS_NEWUSER } from "./USERS_NEWUSER";

/**
 * SC_FORM_CONFIG Database Table (PREFIX: SC, TABLE: FORM_CONFIG)
 * Keyed by <MODEL> (the default design) or <MODEL>,<VERSION>. One file per form, named after its
 * key with `_` for `.` and `,`. Keep the list in key order: two people adding a form then rarely
 * change the same line.
 * Revised to sparse CBS enterprise standards:
 * - Omits empty/dead PARAMETER fields (modelName/codeField on static options)
 * - Assigns canonical FormWidgetType (select, date, amount, switch, text)
 * - Employs semantic width tokens (sm, md, lg, xl, full)
 * - Pure sparse representation without noise
 */
export const SC_FORM_CONFIG: Record<string, StoredConfig<StoredFormConfigRecord>> = {
  ACCOUNT,
  BRANCH,
  CUSTOMER,
  "CUSTOMER,CORPORATE": CUSTOMER_CORPORATE,
  "CUSTOMER,GENERAL": CUSTOMER_GENERAL,
  "CUSTOMER,GOVERNMENT": CUSTOMER_GOVERNMENT,
  "CUSTOMER,STAFF": CUSTOMER_STAFF,
  "FUNDS.TRANSFER": FUNDS_TRANSFER,
  "PASSWORD.RESET,NEW": PASSWORD_RESET_NEW,
  "USER,1.0.0": USER_1_0_0,
  "USER.MGT,AMEND": USER_MGT_AMEND,
  "USER.MGT,CLOSE": USER_MGT_CLOSE,
  "USER.MGT,NEWREQ": USER_MGT_NEWREQ,
  "USER.MGT,TRANSFER": USER_MGT_TRANSFER,
  USERS,
  "USERS,NEWUSER": USERS_NEWUSER,
};

/* -------------------------------------------------------------------------- */
/* Versioned CBS Table Associates (INAU, HIS, DEL)                            */
/* -------------------------------------------------------------------------- */

export const SC_FORM_CONFIG_INAU: Record<string, StoredConfig<StoredFormConfigRecord>> = {};
export const SC_FORM_CONFIG_HIS: Record<string, StoredConfig<StoredFormConfigRecord>[]> = {};
export const SC_FORM_CONFIG_DEL: Record<string, StoredConfig<StoredFormConfigRecord>> = {};

export const SC_FORM_CONFIG_TABLE: CbsVersionedTable<StoredConfig<StoredFormConfigRecord>> = {
  LIVE: SC_FORM_CONFIG,
  INAU: SC_FORM_CONFIG_INAU,
  HIS: SC_FORM_CONFIG_HIS,
  DEL: SC_FORM_CONFIG_DEL,
};
