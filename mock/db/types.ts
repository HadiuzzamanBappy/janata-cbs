import type { AuditStamp } from "@/lib/data-schemas";

/** A record's audit stamp as the core stores it: what the app reads, plus channels and verifiers. */
export interface StoredAuditStamp extends AuditStamp {
  inputChannel?: string;
  authChannel?: string;
  verifiers?: Array<{ verifier: string; verifiedDateTime: string; verificationChannel: string }>;
}

/** A record's `auditData` column as the core stores it: a list of one stamp. */
export type StoredAuditData = StoredAuditStamp[];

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
