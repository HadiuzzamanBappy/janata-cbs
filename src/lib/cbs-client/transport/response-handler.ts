import { type CbsNotification, notifyUser } from "@/lib/cbs-command";
import { type ApiResponse, CBS_API_STATUS, isApiSuccess } from "@/lib/data-schemas";

export interface ResponseHandlerOptions {
  readonly silent?: boolean;
  readonly successTitle?: string;
  readonly successMessage?: string;
  readonly errorMessage?: string;
}

/**
 * Handles CBS response semantics according to banking specification 6.6.
 */
export function handleCbsResponseSemantics<T>(
  json: ApiResponse<T>,
  httpStatus: number,
  options?: ResponseHandlerOptions,
  recordId?: string,
): void {
  if (httpStatus >= 200 && httpStatus < 300 && isApiSuccess(json)) {
    if (options?.successMessage && !options.silent) {
      notifyUser({
        title: options.successTitle || (json.statusCode === 201 ? "Created" : "Success"),
        description: options.successMessage,
        type: "success",
      });
    }
    return;
  }

  if (options?.silent) return;

  const detail = json.errors?.length ? json.errors.join("; ") : "";
  const customOrMessage = options?.errorMessage || json.message;
  const statusCode = json.statusCode || httpStatus;

  const errorSpecs: Record<number, CbsNotification> = {
    401: {
      title: "Authentication Failed",
      description: json.message || "Session expired or invalid credentials. Please log in again.",
      type: "error",
    },
    404: {
      title: "Record Not Found",
      description:
        customOrMessage || `Record #${recordId || ""} not found. Please verify the identifier.`,
      type: "warning",
    },
    409: {
      title: "Duplicate Record",
      description:
        customOrMessage || "This transaction or record has already been applied or posted.",
      type: "warning",
    },
    422: {
      title: "Operation Rejected",
      description:
        customOrMessage ||
        detail ||
        "Business rule rejected this operation. Please do not retry unchanged.",
      type: "error",
    },
    403: {
      title: "Access Denied",
      description: customOrMessage || detail || "You are not allowed to perform this operation.",
      type: "error",
    },
    400: {
      title: "Validation Error",
      description:
        customOrMessage || detail || "Validation or envelope error. Please correct the request.",
      type: "error",
    },
  };

  const current: CbsNotification = errorSpecs[statusCode] || {
    title: statusCode >= 500 ? "Service Unavailable" : "CBS Error",
    description: customOrMessage || detail || "Request failed",
    type: "error",
  };

  notifyUser(current);
}

/**
 * Reads a BFF reply as an `ApiResponse`. A body that isn't JSON (a gateway's HTML error page, a
 * crashed server) becomes an ERROR envelope carrying the HTTP status, never a parse exception.
 */
export async function readApiResponse<T>(res: Response): Promise<ApiResponse<T>> {
  return res.json().catch(() => ({
    status: CBS_API_STATUS.ERROR,
    statusCode: res.status,
    message: `Request failed (HTTP ${res.status})`,
    errors: [`Request failed (HTTP ${res.status})`],
    timestamp: new Date().toISOString(),
  }));
}
