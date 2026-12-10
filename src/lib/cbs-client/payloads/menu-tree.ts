import type { CbsWirePayload, MenuTreeRecord } from "@/lib/data-schemas";
import { CBS_MAIN_MENU_ID, CbsControlTable } from "@/types";
import { createModelPayloads, type ModelOptions } from "./base-model";

const baseMenuTree = createModelPayloads<MenuTreeRecord>(CbsControlTable.MENU_TREE);

/**
 * Navigation trees (`MENU.TREE`). Everyone reads the one main menu, `MENU.ONE`; the Menu
 * Designer reads the tree it edits by its ID. Both are `GET` + `S`.
 */
export const menuTreePayloads = {
  ...baseMenuTree,

  /** `GET` + `S` on the tree `recordId`, or on the main menu (`CBS_MAIN_MENU_ID`) without one. */
  get: (recordId?: string, options?: ModelOptions): CbsWirePayload =>
    baseMenuTree.get(recordId?.trim() || CBS_MAIN_MENU_ID, options),
};
