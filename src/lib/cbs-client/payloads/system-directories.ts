import { CbsControlTable } from "@/types";
import { createModelPayloads } from "./base-model";

/**
 * Fixed system tables under the base record requests: one instance each, shared by the lookup
 * and schema queries and `cbs.branch`, `cbs.control`, `cbs.menu`, `cbs.modelConfig` and
 * `cbs.formConfig`.
 */
export const branchPayloads = createModelPayloads(CbsControlTable.BRANCH);
export const controlPayloads = createModelPayloads(CbsControlTable.CONTROL);
export const menuPayloads = createModelPayloads(CbsControlTable.MENU);
export const modelConfigPayloads = createModelPayloads(CbsControlTable.MODEL_DEFINITION);
export const formConfigPayloads = createModelPayloads(CbsControlTable.FORM_CONFIG);
