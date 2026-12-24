import {
  CbsRecordFunction,
  CbsRequestType,
  type CbsUserSecurityContext,
  isAllowedPair,
  isCbsMutationRequest,
} from "@/types";

/**
 * Checks if a user has a specific function code right in their accessibility rights.
 */
export function hasAccessibilityRight(
  granted?: readonly string[] | null,
  required?: CbsRecordFunction,
): boolean {
  if (!granted || !required) return false;
  return granted.includes(required);
}

const normalized = (value?: string | null): string => (value ?? "").trim().toUpperCase();

/**
 * The one right a request needs: the record function it sends, 1:1, when `CBS_REQUEST_PAIRS`
 * lets its request type carry it; `null` for any other pair, which nobody may send.
 */
function requiredRight(
  requestType: string,
  recordFunction?: string | null,
): CbsRecordFunction | null {
  return isAllowedPair(requestType, recordFunction)
    ? (normalized(recordFunction) as CbsRecordFunction)
    : null;
}

/** An authorize: `PUT` + `A`. */
export function isAuthorizeRequest(requestType: string, recordFunction?: string | null): boolean {
  return (
    normalized(requestType) === CbsRequestType.PUT &&
    normalized(recordFunction) === CbsRecordFunction.AUTHORIZE
  );
}

/** A verify, the step before an authorize on level 2 or more: `PUT` + `V`. */
export function isVerifyRequest(requestType: string, recordFunction?: string | null): boolean {
  return (
    normalized(requestType) === CbsRequestType.PUT &&
    normalized(recordFunction) === CbsRecordFunction.VERIFY
  );
}

/** A reverse, or a reject of a pending copy (the core knows which): `REV` + `R`. */
export function isReverseRequest(requestType: string, recordFunction?: string | null): boolean {
  return (
    normalized(requestType) === CbsRequestType.REV &&
    normalized(recordFunction) === CbsRecordFunction.REVERSE
  );
}

/**
 * Server-side gate for API route handlers (e.g. /api/proxy): the user must hold the right of the
 * record function sent (`requiredRight`). A pair outside `CBS_REQUEST_PAIRS` is refused here
 * too, so this check never depends on the schema having run first. Returns null if allowed.
 */
export function verifyUserRecordAccess(
  user: CbsUserSecurityContext,
  requestType: string,
  recordFunction?: string | null,
): { message: string; funcCode?: CbsRecordFunction } | null {
  const funcCode = requiredRight(requestType, recordFunction);
  if (!funcCode) {
    return {
      message: `Access Denied: ${normalized(requestType) || "a request"} can't carry record function '${normalized(recordFunction)}'.`,
    };
  }
  if ((user.accessibility ?? []).includes(funcCode)) return null;
  return {
    message: `Access Denied: Missing '${funcCode}' capability in user profile.`,
    funcCode,
  };
}

/**
 * Server-side gate for zero-auth (`authLevel: 0`, trailing-comma screens). A level-0 mutation
 * authorizes the record in the same step, so the sender must also hold the Authorize ('A') right.
 * Returns null if allowed, or an error payload if denied.
 */
export function verifyZeroAuthAccess(
  user: CbsUserSecurityContext,
  requestType: string,
  authLevel?: number,
): { message: string; funcCode: CbsRecordFunction } | null {
  if (authLevel !== 0 || !isCbsMutationRequest(requestType)) return null;
  if (hasAccessibilityRight(user.accessibility, CbsRecordFunction.AUTHORIZE)) return null;

  return {
    message: `Access Denied: Zero-auth entry requires the '${CbsRecordFunction.AUTHORIZE}' capability in user profile.`,
    funcCode: CbsRecordFunction.AUTHORIZE,
  };
}
