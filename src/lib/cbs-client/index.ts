import type { CbsControlTable } from "@/types";
import { createModelPayloads } from "./payloads/base-model";
import { inquiryConfigPayloads, inquiryPayloads } from "./payloads/inquiry";
import { menuTreePayloads } from "./payloads/menu-tree";
import {
  branchPayloads,
  controlPayloads,
  formConfigPayloads,
  menuPayloads,
  modelConfigPayloads,
} from "./payloads/system-directories";
import { lookupQueries } from "./queries/lookups";
import {
  buildOperationalForm,
  formConfigRecordId,
  ModelConfigNotFoundError,
  modelConfigRecordKey,
  SCHEMA_ROOT_KEYS,
  schemaQueries,
} from "./queries/schemas";
import { cbsAuth } from "./transport/auth-client";
import { type SendCbsOptions, sendCbsRequest } from "./transport/proxy-client";

export type { CbsModelPayloadFactory } from "./payloads/base-model";
export type { SendCbsOptions };
export { buildOperationalForm, cbsAuth, formConfigRecordId, ModelConfigNotFoundError };

/**
 * Unified TanStack v5 queryOptions facade:
 * - `schemas`: Blueprints, forms, inquiries, metamodels & nav hierarchy
 * - `lookups`: Reference directories, system catalogs & form dropdown options
 */
export const cbsQueries = {
  model: (controlName: CbsControlTable | string) => ({
    lookup: () => lookupQueries.modelLookup(controlName),
  }),

  // Reference directories
  branch: {
    list: lookupQueries.branchList,
  },

  // Navigation & Menu
  menu: {
    list: lookupQueries.menuList,
  },
  menuTree: {
    active: schemaQueries.menuTreeActive,
  },

  // System Controls & Screens
  control: {
    list: lookupQueries.controlList,
  },

  // Meta-configuration designers & operational blueprints
  modelConfig: {
    record: schemaQueries.modelConfigRecord,
    recordKey: modelConfigRecordKey,
  },
  formConfig: {
    schemaRootKey: SCHEMA_ROOT_KEYS.formConfig,
    schema: schemaQueries.formConfigSchema,
    modelFormIds: lookupQueries.modelFormIds,
  },
  inquiryConfig: {
    schemaRootKey: SCHEMA_ROOT_KEYS.inquiryConfig,
    schema: schemaQueries.inquiryConfigSchema,
  },
} as const;

/**
 * Universal CBS client facade for wire transport and payload factories.
 */
export const cbs = {
  send: sendCbsRequest,
  model: createModelPayloads,

  // Fixed system directories
  branch: branchPayloads,
  control: controlPayloads,
  menu: menuPayloads,
  menuTree: menuTreePayloads,

  // Meta-configuration designers
  modelConfig: modelConfigPayloads,
  formConfig: formConfigPayloads,
  inquiryConfig: inquiryConfigPayloads,

  // Query & security engines
  inquiry: inquiryPayloads,
} as const;
