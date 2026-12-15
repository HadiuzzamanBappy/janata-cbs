/**
 * The sidebar menu: a MENU.TREE record (a tree of folders and screens) and the MENU catalog entries
 * the menu designer places in the tree. The save rules are in menu-designer-save-schema.
 */
import { z } from "zod";
import { auditDataSchema } from "./common-schema";

export const menuTypeSchema = z.enum(["GROUP", "INQUIRY", "FORM", "REPORT"]);
export type MenuType = z.infer<typeof menuTypeSchema>;

/** Open in a workbench tab (`SCREEN`) or a popup window (`POPUP`). */
export const menuActionSchema = z.enum(["SCREEN", "POPUP"]);
export type MenuAction = z.infer<typeof menuActionSchema>;

const baseMenuItemSchema = z.object({
  id: z.string().min(1, "Item ID is required"),
  /** The MENU catalog entry it came from, so the designer can tell it is already placed. */
  menuId: z.union([z.number(), z.string()]).optional(),
  label: z.string().trim().min(1, "Menu label is required"),
  command: z
    .string()
    .trim()
    .nullish()
    .transform((v) => v ?? undefined)
    .optional(),
  componentName: z.string().trim().optional(),
  menuType: menuTypeSchema.optional(),
  menuAction: menuActionSchema.optional(),
  isVisible: z.boolean().default(true),
  orderIndex: z.number().default(0),
});

/** One item of the sidebar, sidebar drawer and designer canvas; a folder has its items in `children`. */
export type MenuItem = z.infer<typeof baseMenuItemSchema> & { children: MenuItem[] };

const menuItemSchema: z.ZodType<MenuItem> = baseMenuItemSchema.extend({
  children: z.lazy(() => z.array(menuItemSchema)).default([]),
});

/** A folder, not a screen: a `GROUP`, an item with no command, or one with items inside. */
export function isMenuFolderNode(
  node: Pick<MenuItem, "command" | "children" | "menuType">,
): boolean {
  if (node.menuType === "GROUP") return true;
  if (!node.command?.trim()) return true;
  return node.children.length > 0;
}

/**
 * A `MENU` catalog entry the designer can place in the tree. It is also the designer's drag
 * payload, read back from `dataTransfer` (which any window can fill), so every drop is parsed
 * with this schema before it touches the tree.
 */
export const menuCatalogActionItemSchema = z.object({
  id: z.string().min(1),
  label: z.string(),
  command: z.string(),
  menuType: menuTypeSchema.optional(),
  menuAction: menuActionSchema.optional(),
});
export type MenuCatalogActionItem = z.infer<typeof menuCatalogActionItemSchema>;

export const menuTreeRecordSchema = z.object({
  recordId: z.string().trim().optional(),
  treeDescription: z.string().trim().min(1, "Tree Description is required"),
  isActive: z.boolean().optional(),
  menuTree: z.array(menuItemSchema).default([]),
  auditData: auditDataSchema.optional(),
});
export type MenuTreeRecord = z.infer<typeof menuTreeRecordSchema>;
