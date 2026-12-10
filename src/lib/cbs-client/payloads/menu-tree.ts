import type { CbsWirePayload, MenuTreeRecord } from "@/lib/data-schemas";
import { CBS_MAIN_MENU_ID, CbsControlTable } from "@/types";
import { createModelPayloads, type OpenOptions } from "./base-model";

const baseMenuTree = createModelPayloads<MenuTreeRecord>(CbsControlTable.MENU_TREE);

/**
 * Navigation trees (`MENU.TREE`). Everyone reads the one main menu, `MENU.ONE`; the Menu
 * Designer opens the tree it edits by its ID, with the function the operator chose.
 */
export const menuTreePayloads = {
  ...baseMenuTree,

  /** `GET` on the tree `recordId` (`S` unless an open function is given), or on `CBS_MAIN_MENU_ID`. */
  get: (recordId?: string, options?: OpenOptions): CbsWirePayload =>
    baseMenuTree.get(recordId?.trim() || CBS_MAIN_MENU_ID, options),
};
