/**
 * @fileoverview Native drag and drop data of the menu designer's catalog. Every drag is written and
 * read here, under the designer's own MIME type and through `menuCatalogActionItemSchema`, so a drop
 * from another app or window never reaches the tree unchecked.
 *
 * @module features/system/menu-designer/utils/catalog-drag
 */

import type * as React from "react";
import { readJsonDrag, writeJsonDrag } from "@/lib/core-utils";
import { type MenuCatalogActionItem, menuCatalogActionItemSchema } from "@/lib/data-schemas";

const CATALOG_DRAG_MIME = "application/x-cbs-menu-designer";

export function writeCatalogDrag(e: React.DragEvent, item: MenuCatalogActionItem): void {
  writeJsonDrag(e.dataTransfer, CATALOG_DRAG_MIME, item);
  e.dataTransfer.effectAllowed = "copy";
}

/** The dragged catalog item, or null when the drop carries none or a malformed one. */
export function readCatalogDrag(e: React.DragEvent): MenuCatalogActionItem | null {
  return readJsonDrag(e.dataTransfer, CATALOG_DRAG_MIME, menuCatalogActionItemSchema);
}
