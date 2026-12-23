import type { AuditStamp } from "@/lib/data-schemas";

/** A record's `auditData` column as the core stores it: a list of one stamp. */
export type StoredAuditData = AuditStamp[];

/** A config record as stored: its `auditData` with every field of the core's stamp. */
export type StoredConfig<T> = Omit<T, "auditData"> & { auditData?: StoredAuditData };

/**
 * CBS Table Associate Suffixes:
 * - LIVE: Authorized live records (Production)
 * - INAU: Input / Unauthorized records waiting for checker authorization
 * - HIS: Historical audit snapshots from previous modifications
 * - DEL: Soft-deleted / reversed records
 */
export type CbsTableVersion = "LIVE" | "INAU" | "HIS" | "DEL";

export interface CbsVersionedTable<T = Record<string, unknown>> {
  LIVE: Record<string, T>;
  INAU: Record<string, T>;
  HIS: Record<string, T[]>;
  DEL: Record<string, T>;
}
