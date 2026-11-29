import { CbsControlTable } from "@/types";
import { createModelPayloads } from "./base-model";

/**
 * Fixed system directories under the base record verbs: one instance each, shared by the lookup
 * queries and `cbs.branch`, `cbs.control` and `cbs.menu`.
 */
export const branchPayloads = createModelPayloads(CbsControlTable.BRANCH);
export const controlPayloads = createModelPayloads(CbsControlTable.CONTROL);
export const menuPayloads = createModelPayloads(CbsControlTable.MENU);
