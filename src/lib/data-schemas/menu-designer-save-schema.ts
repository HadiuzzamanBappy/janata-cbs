/** The save rules (PUT) of a MENU.TREE record, on top of its read schema. */
import { isMenuFolderNode, type MenuItem, menuTreeRecordSchema } from "./menu-designer-schema";

/** The deepest a menu item may sit (top level is 1). */
const MAX_MENU_TREE_DEPTH = 4;

/**
 * The record schema plus the designer's save rules: no item deeper than `MAX_MENU_TREE_DEPTH`, no
 * empty folder, and no command placed twice. Reads and holds stay on `menuTreeRecordSchema` (a held
 * tree still needs a description, and every item an ID and a label). Used
 * by the MENU.TREE designer before saving and by `/api/proxy` on every save (PUT) to MENU.TREE.
 */
export const menuTreeSaveSchema = menuTreeRecordSchema.superRefine((record, ctx) => {
  const placedCommands = new Map<string, string>(); // upper-case command -> label

  const check = (nodes: MenuItem[], path: (string | number)[], depth: number) => {
    nodes.forEach((node, idx) => {
      const nodePath = [...path, idx];
      const issue = (key: string, message: string) =>
        ctx.addIssue({ code: "custom", path: [...nodePath, key], message });

      if (depth > MAX_MENU_TREE_DEPTH) {
        issue(
          "children",
          `Item "${node.label}" is deeper than the ${MAX_MENU_TREE_DEPTH} levels a menu allows`,
        );
      }
      if (isMenuFolderNode(node)) {
        if (node.children.length === 0) {
          issue("children", `Folder "${node.label}" is empty: add items or remove it`);
        }
      } else if (node.command) {
        const command = node.command.toUpperCase();
        const placedIn = placedCommands.get(command);
        if (placedIn) {
          issue("command", `Command "${command}" in "${node.label}" is already in "${placedIn}"`);
        } else {
          placedCommands.set(command, node.label);
        }
      }
      check(node.children, [...nodePath, "children"], depth + 1);
    });
  };

  check(record.menuTree, ["menuTree"], 1);
});
