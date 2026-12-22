import "server-only";

import {
  type CbsTableVersion,
  type CbsVersionedTable,
  getVersionedTable,
  SC_MODEL_CONFIG,
} from "@mock/db";

type StoredRecord = Record<string, unknown>;
type Bucket = Record<string, StoredRecord>;

export interface ResolvedTable {
  name: string;
  LIVE: Bucket;
  INAU: Bucket;
  DEL: Bucket;
  table: CbsVersionedTable<StoredRecord>;
  /** `[recordId, stored record]` of one bucket (default `LIVE`), in table order. */
  entries: (version?: CbsTableVersion) => Array<[string, StoredRecord]>;
  /** The model of the table (ID prefix, user-defined IDs), when SC_MODEL_CONFIG has one. */
  model?: (typeof SC_MODEL_CONFIG)[string];
}

/**
 * Resolves a control name (`ACCOUNT`), model key or physical name (`AC_ACCOUNT`) to its mock
 * table, as named (the BFF sends it upper-cased). A `$UNA` suffix names the same table (the
 * caller reads its `INAU` bucket).
 */
export function resolveTable(controlName: string): ResolvedTable | null {
  const clean = controlName.split("$")[0] ?? "";
  if (!clean) return null;
  const table = getVersionedTable<StoredRecord>(clean);
  if (!table?.LIVE) return null;

  const model =
    SC_MODEL_CONFIG[clean] ||
    Object.values(SC_MODEL_CONFIG).find(
      (m) => m.TABLENAME === clean || `${m.PREFIX}_${m.TABLENAME}` === clean,
    );
  return {
    name: clean,
    LIVE: table.LIVE,
    INAU: table.INAU ?? {},
    DEL: table.DEL ?? {},
    table,
    entries: (version = "LIVE") => {
      const bucket = table[version];
      return bucket && !Array.isArray(bucket) ? Object.entries(bucket as Bucket) : [];
    },
    model,
  };
}

/**
 * A stored record in the core's REST shape: `{ recordId, record }`. The ID is the table key and is
 * taken out of the columns; the audit block stays inside `record`, as the model's `auditData`
 * column.
 */
export function toCoreRecord(recordId: string, stored: StoredRecord) {
  const { recordId: _id, ...record } = stored;
  return { recordId, record };
}
