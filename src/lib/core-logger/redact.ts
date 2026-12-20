/* -------------------------------------------------------------------------- */
/* Sensitive Key Patterns & Detectors                                         */
/* -------------------------------------------------------------------------- */

const SENSITIVE_KEY_PATTERNS = [
  /pass/i,
  /secret/i,
  /token/i,
  /authorization/i,
  /bearer/i,
  /pin/i,
  /cvv/i,
  /ssn/i,
  /apikey/i,
  /privatekey/i,
  /creditcard/i,
];

/**
 * Checks if a key matches any known sensitive/credential patterns.
 * @internal Exported only for scripts/verify.
 */
export function isSensitiveKey(key: string): boolean {
  return SENSITIVE_KEY_PATTERNS.some((pattern) => pattern.test(key));
}

/* -------------------------------------------------------------------------- */
/* Account Masking                                                            */
/* -------------------------------------------------------------------------- */

/**
 * Masks account numbers keeping only prefix and last 4 digits (e.g. "AC****1234").
 * @internal Exported only for scripts/verify.
 */
export function maskAccountNumber(val: string): string {
  const digits = val.replace(/\D/g, "");
  if (digits.length >= 8) {
    const prefix = val.slice(0, 2);
    const last4 = digits.slice(-4);
    return `${prefix}****${last4}`;
  }
  return "****";
}

/* -------------------------------------------------------------------------- */
/* Recursive Data Redaction                                                   */
/* -------------------------------------------------------------------------- */

/**
 * Recursively traverses data to mask sensitive properties and financial account strings.
 */
export function redactSensitiveData(data: unknown, seen = new WeakSet()): unknown {
  if (data === null || data === undefined) {
    return data;
  }

  if (typeof data === "string") {
    // Check if string explicitly starts with banking account prefixes (e.g., AC12345678, SB12345678)
    if (/^(?:AC|SB|CD|FD|LN|ac|sb|cd|fd|ln)\d{6,14}$/.test(data)) {
      return maskAccountNumber(data);
    }
    return data;
  }

  if (typeof data !== "object") {
    return data;
  }

  // Circular reference guard: `seen` holds only the objects on the current path, so an object
  // that appears twice side by side is logged twice
  if (seen.has(data)) {
    return "[Circular]";
  }

  if (data instanceof Error) {
    return {
      name: data.name,
      message: data.message,
      stack: data.stack,
    };
  }

  seen.add(data);
  let redacted: unknown;
  if (Array.isArray(data)) {
    redacted = data.map((item) => redactSensitiveData(item, seen));
  } else {
    const fields: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(data as Record<string, unknown>)) {
      if (isSensitiveKey(key)) {
        fields[key] = "[REDACTED]";
      } else if (/account/i.test(key) && typeof val === "string" && val.length >= 4) {
        fields[key] = maskAccountNumber(val);
      } else {
        fields[key] = redactSensitiveData(val, seen);
      }
    }
    redacted = fields;
  }
  seen.delete(data);

  return redacted;
}
