import { unwrapRecordsPayload } from "./core-record-parser";

/** One branch of the core's branch directory (`GET` + `L` on `BRANCH`), as the switcher lists it. */
export interface BranchDirectoryItem {
  readonly code: string;
  readonly name: string;
  readonly branchType: string;
}

const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "");

/**
 * Parses a decoded branch directory payload: `recordId` → code, `branchTitle` → name, each value
 * trimmed (stored titles can be padded). A row without a code is dropped. The branch model
 * requires a title and a type, so none is made up. Used by the client branch list and by the
 * server's branch-switch check, so both read the core's records the same way.
 */
export function parseBranchDirectory(data: unknown): BranchDirectoryItem[] {
  return unwrapRecordsPayload(data)
    .map((b) => ({
      code: text(b.recordId),
      name: text(b.branchTitle),
      branchType: text(b.branchType),
    }))
    .filter((b) => Boolean(b.code));
}
