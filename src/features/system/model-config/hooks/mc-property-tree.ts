/**
 * @fileoverview Column lookup and immutable updates by SN across a model's property tree: an
 * `Object` column's sub-columns (`PROP`) may be objects too, at any depth.
 *
 * @module features/system/model-config/hooks/mc-property-tree
 */

import type { ModelProperty } from "@/lib/data-schemas";

/** Every column of the tree, each parent before its sub-columns. */
export function flattenProperties(props: readonly ModelProperty[]): ModelProperty[] {
  return props.flatMap((p) => [p, ...flattenProperties(p.PROP ?? [])]);
}

/** New columns with the one of this SN replaced by `fn(column)`, or removed when it returns null. */
export function updatePropertyDeep(
  props: readonly ModelProperty[],
  sn: string,
  fn: (prop: ModelProperty) => ModelProperty | null,
): ModelProperty[] {
  return props.flatMap((p) => {
    if (p.SN === sn) return fn(p) ?? [];
    return p.PROP?.length ? { ...p, PROP: updatePropertyDeep(p.PROP, sn, fn) } : p;
  });
}
