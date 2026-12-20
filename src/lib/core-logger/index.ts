import { type LogLevel, logLevelSchema } from "@/lib/data-schemas";
import { redactSensitiveData } from "./redact";

/* -------------------------------------------------------------------------- */
/* Log Levels                                                                 */
/* -------------------------------------------------------------------------- */

interface LogEntry {
  timestamp: string;
  level: LogLevel;
  message: string;
  context?: string;
  data?: unknown;
}

/**
 * `LOG_LEVEL`, read on the server only (the browser has no such key). Missing or unknown means
 * `debug` in development and `info` in production; the env check refuses an unknown value too.
 */
function configuredLevel(): LogLevel {
  const configured = logLevelSchema.safeParse(process.env.LOG_LEVEL?.trim());
  if (configured.success) return configured.data;
  return process.env.NODE_ENV === "production" ? "info" : "debug";
}

const severity = (level: LogLevel) => logLevelSchema.options.indexOf(level);

/* -------------------------------------------------------------------------- */
/* Banking Logger Implementation                                              */
/* -------------------------------------------------------------------------- */

class BankingLogger {
  private readonly minLevel = configuredLevel();

  private write(entry: LogEntry): void {
    const isProd = process.env.NODE_ENV === "production";
    const isBrowser = typeof window !== "undefined";

    // Clean sensitive properties before logging
    const safeData = entry.data !== undefined ? redactSensitiveData(entry.data) : undefined;

    if (isProd && !isBrowser) {
      // Machine-readable JSON output for ELK / Datadog / CloudWatch / audit systems
      const jsonPayload = JSON.stringify({
        ...entry,
        data: safeData,
      });

      if (entry.level === "error") {
        process.stderr.write(`${jsonPayload}\n`);
      } else {
        process.stdout.write(`${jsonPayload}\n`);
      }
      return;
    }

    // Development & Browser formatted logging
    const prefix = `[${entry.timestamp}] [${entry.level.toUpperCase()}]${
      entry.context ? ` [${entry.context}]` : ""
    }:`;

    switch (entry.level) {
      case "debug":
        console.debug(prefix, entry.message, safeData ?? "");
        break;
      case "info":
        console.info(prefix, entry.message, safeData ?? "");
        break;
      case "warn":
        console.warn(prefix, entry.message, safeData ?? "");
        break;
      case "error":
        console.error(prefix, entry.message, safeData ?? "");
        break;
    }
  }

  private log(level: LogLevel, message: string, data?: unknown, context?: string) {
    if (severity(level) < severity(this.minLevel)) return;

    this.write({
      timestamp: new Date().toISOString(),
      level,
      message,
      context,
      data,
    });
  }

  debug(message: string, data?: unknown) {
    this.log("debug", message, data);
  }

  info(message: string, data?: unknown) {
    this.log("info", message, data);
  }

  warn(message: string, data?: unknown) {
    this.log("warn", message, data);
  }

  error(message: string, data?: unknown) {
    this.log("error", message, data);
  }

  /**
   * A logger whose every line names where it came from (e.g. `logger.withContext("REDIS")`).
   */
  withContext(context: string) {
    return {
      debug: (msg: string, data?: unknown) => this.log("debug", msg, data, context),
      info: (msg: string, data?: unknown) => this.log("info", msg, data, context),
      warn: (msg: string, data?: unknown) => this.log("warn", msg, data, context),
      error: (msg: string, data?: unknown) => this.log("error", msg, data, context),
    };
  }
}

/* -------------------------------------------------------------------------- */
/* Exports & Singleton Instance                                               */
/* -------------------------------------------------------------------------- */

export const logger = new BankingLogger();
export { isSensitiveKey, maskAccountNumber, redactSensitiveData } from "./redact";
