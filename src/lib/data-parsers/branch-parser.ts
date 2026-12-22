import type { CoreRecord } from "@/lib/data-schemas";
import { readCoreRecords } from "./core-record-parser";

/** One branch of the core's branch directory (`GET` + `L` on `BRANCH`), as the switcher lists it. */
export interface BranchDirectoryItem {
  readonly code: string;
  readonly name: string;
  readonly branchType: string;
}

const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "");

/**
 * One `BRANCH` record as the switcher lists it: `recordId` → code, `branchTitle` → name, each value
 * trimmed (stored titles can be padded). The branch model requires a title and a type, so none is
 * made up. Used by the client branch list and by the server's branch-switch check, so both read
 * the core's records the same way.
 */
export function toBranchItem({ recordId, record }: CoreRecord): BranchDirectoryItem {
  return {
    code: text(recordId),
    name: text(record.branchTitle),
    branchType: text(record.branchType),
  };
}

/** The branch directory from a `GET` + `L` reply; a row without a code is dropped. */
export function parseBranchDirectory(data: unknown): BranchDirectoryItem[] {
  return readCoreRecords(data)
    .map(toBranchItem)
    .filter((b) => Boolean(b.code));
}
