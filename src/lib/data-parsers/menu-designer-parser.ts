import {
  isMenuFolderNode,
  type MenuItem,
  type MenuTreeRecord,
  type MenuType,
  menuTreeRecordSchema,
} from "@/lib/data-schemas";

type MenuTreeRead = { success: true; data: MenuTreeRecord } | { success: false; error: string };

/**
 * A `MENU.TREE` record from the core (the flat `data` of a `GET` reply), checked by the read
 * schema. Every stored tree passed the proxy's save or hold check, so one that fails came from
 * outside the app and is fixed at the core.
 */
export function parseMenuTreeRecord(data: unknown): MenuTreeRead {
  const parsed = menuTreeRecordSchema.safeParse(data);
  if (parsed.success) return { success: true, data: parsed.data };
  const [issue] = parsed.error.issues;
  return {
    success: false,
    error: `The menu tree fails its schema at ${issue.path.join(".") || "the record"}: ${issue.message}`,
  };
}

/**
 * A menu item's type, for its icon: the stored one, else `GROUP` for a folder, `INQUIRY` for an
 * `INQ …` command, else `FORM`. The REST core's stored items carry none.
 */
function menuTypeOf(item: MenuItem): MenuType {
  if (item.menuType) return item.menuType;
  if (isMenuFolderNode(item)) return "GROUP";
  return item.command?.toUpperCase().startsWith("INQ") ? "INQUIRY" : "FORM";
}

/** The items the sidebar shows: a hidden item (and all it holds) is dropped at every level. */
function visibleItems(items: MenuItem[]): MenuItem[] {
  return items
    .filter((item) => item.isVisible)
    .map((item) => ({
      ...item,
      menuType: menuTypeOf(item),
      children: visibleItems(item.children),
    }));
}

/** The sidebar's items from the active tree (`GET` + `S` on `MENU.ONE`), each with its type. */
export function parseMNU(
  data: unknown,
): { success: true; data: MenuItem[] } | { success: false; error: string } {
  const tree = parseMenuTreeRecord(data);
  return tree.success ? { success: true, data: visibleItems(tree.data.menuTree) } : tree;
}

/**
 * One item for the wire: text trimmed, its type written, and an action only on a screen (a folder
 * opens nothing). A folder keeps an empty command, as the core stores it.
 */
function sanitizeMenuTreeNode(node: MenuItem): MenuItem {
  const item: MenuItem = {
    ...node,
    command: node.command?.trim() ?? "",
    children: node.children.map((child) => sanitizeMenuTreeNode(child)),
  };
  const isFolder = isMenuFolderNode(item);
  return {
    id: node.id,
    menuId: node.menuId,
    label: node.label.trim(),
    command: item.command,
    menuType: menuTypeOf(item),
    menuAction: isFolder ? undefined : (node.menuAction ?? "SCREEN"),
    isVisible: node.isVisible,
    children: item.children,
  };
}

/** The designer's tree as the core stores it, for a save, a hold and the JSON tab. */
export function sanitizeMenuTreeRecord(record: MenuTreeRecord): MenuTreeRecord {
  return {
    recordId: record.recordId?.trim().toUpperCase() || undefined,
    treeDescription: record.treeDescription.trim(),
    isActive: record.isActive ?? true,
    menuTree: record.menuTree.map((item) => sanitizeMenuTreeNode(item)),
    ...(record.auditData ? { auditData: record.auditData } : {}),
  };
}
