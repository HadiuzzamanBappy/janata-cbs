import type {
  CbsOpenFunction,
  CbsRecordFunction,
  CbsRecordOrigin,
  CbsScreenMode,
  CbsUserSecurityContext,
} from "@/types";
import type { CbsRecordAction } from "./record-actions";

/** What decides whether a form's buttons are enabled: the user, and the open record's maker, origin, status and open function. */
export interface CbsAccessContext {
  /** User security profile or session context */
  readonly user?: CbsUserSecurityContext | null;
  /** Active user ID (defaults to user.userId; used for Four-Eyes verification) */
  readonly userId?: string;
  /** Rights, one per record function (defaults to `user.accessibility`) */
  readonly grantedRights?: readonly string[];
  /** User ID of the record's maker (`auditData.inputter`), for Four-Eyes */
  readonly recordInputter?: string;
  /**
   * Where the open record came from: Commit needs `N` for a new record, `U` for a loaded one.
   * `null`: no record is loaded (its read failed or hasn't answered), so only Return works.
   */
  readonly recordOrigin?: CbsRecordOrigin | null;
  /** Current form state */
  readonly mode?: CbsScreenMode;
  /** The record's status as the core sent it (`auditData.recordStatus`); none is `LIVE` (`""`) */
  readonly recordStatus?: string;
  /** The function the open record was read with (`GET` + it); null with no record */
  readonly openFunction?: CbsOpenFunction | null;
}

/** The evaluated rights and Four-Eyes result for the current user and record. */
export interface CbsAccessResult {
  /** True when the user holds the right of a record function */
  readonly hasFunctionRight: (code: CbsRecordFunction) => boolean;
  /** True when a button of `RECORD_ACTIONS` is enabled: its right, state, open record and Four-Eyes */
  readonly can: (action: CbsRecordAction) => boolean;
  /** Why a button is disabled (right, state, open function or status, Four-Eyes), or null when enabled */
  readonly getDisableReason: (action: CbsRecordAction) => string | null;
  /** True unless the form is in `EDIT` */
  readonly isReadOnly: boolean;
  /** True when the user is the record's maker */
  readonly isFourEyesViolation: boolean;
  /** All rights the user holds */
  readonly grantedRights: readonly CbsRecordFunction[];
}
