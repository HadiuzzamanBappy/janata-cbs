/**
 * The environment, checked once: a missing or bad value stops the app with a clear error instead
 * of failing later. `envSchema` holds the server's keys, `publicEnvSchema` the `NEXT_PUBLIC_*`
 * keys built into the browser code. Keys and sections follow `.env.example`.
 */

import { z } from "zod";
import { DEFAULT_SERVICE } from "./common-schema";

/** `true` / `1` or `false` / `0` (any case); empty or missing = the default; anything else fails. */
const booleanEnv = (defaultValue: boolean) =>
  z
    .string()
    .trim()
    .toLowerCase()
    .pipe(z.enum(["true", "1", "false", "0", ""]))
    .optional()
    .transform((value) => (value ? value === "true" || value === "1" : defaultValue));

/** A whole number above zero. */
const positiveInt = (defaultValue: number) =>
  z.coerce.number().int().positive().default(defaultValue);

const trimSlashes = (url: string) => url.replace(/\/+$/, "");

/** An http(s) base URL the BFF can POST to (it adds `/auth/…` or `/transaction`). */
function isHttpBaseUrl(address: string): boolean {
  return /^https?:\/\//i.test(address) && URL.canParse(address);
}

export const envSchema = z
  .object({
    // Runtime
    NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
    LOG_LEVEL: z.enum(["debug", "info", "warn", "error"]).default("info"),
    DATA_SOURCE: z.enum(["rest", "static"]).default("rest"),

    // Security
    LOGIN_LIMIT: positiveInt(3),
    USE_HTTPS: booleanEnv(false),

    // Core
    CORE_URL: z.string().trim().default("").transform(trimSlashes),
    CORE_TIMEOUT_MS: positiveInt(8000),
    CLIENT_ID: z.string().trim().default("web-client"),

    // Cache (Redis)
    CACHE_ENABLED: booleanEnv(true),
    REDIS_URL: z.string().trim().default("redis://127.0.0.1:6379"),
    REDIS_KEY_PREFIX: z.string().trim().default("cbs"),
    CACHE_COOLDOWN_MS: z.coerce.number().int().nonnegative().default(5000),
    MENU_TTL_SECONDS: positiveInt(600),
    SPEC_TTL_SECONDS: positiveInt(3600),
    CACHE_INVALIDATE_TOKEN: z.string().trim().default(""),
  })
  .superRefine((env, ctx) => {
    if (env.DATA_SOURCE === "rest" && !isHttpBaseUrl(env.CORE_URL)) {
      ctx.addIssue({
        code: "custom",
        path: ["CORE_URL"],
        message: "CORE_URL must be an http(s):// base URL when DATA_SOURCE is 'rest'",
      });
    }
    if (env.CACHE_ENABLED && !/^rediss?:\/\//i.test(env.REDIS_URL)) {
      ctx.addIssue({
        code: "custom",
        path: ["REDIS_URL"],
        message: "REDIS_URL must be a redis:// or rediss:// URL when CACHE_ENABLED is true",
      });
    }
  });

export type Env = z.infer<typeof envSchema>;

/**
 * The `NEXT_PUBLIC_*` keys, parsed in `core-config/client.ts` for the browser and the server
 * alike. `pnpm build` builds them into the code, so a bad value fails the build.
 */
export const publicEnvSchema = z.object({
  NEXT_PUBLIC_APP_KEY: z.string().trim().default("cbs"),
  NEXT_PUBLIC_CENTRAL_BRANCH: z.string().trim().default("JB9999"),
  NEXT_PUBLIC_LOGOUT_TIME: positiveInt(10),
  NEXT_PUBLIC_LOOKUP_PAGE_SIZE: positiveInt(1000),
  NEXT_PUBLIC_MAX_OPEN_TABS: positiveInt(15),
});

const SERVICE_ENV_KEY = /^SERVICE_([A-Z0-9]+)_URL$/;

/**
 * Collects every `SERVICE_<NAME>_URL` into `{ name (lowercase): base URL }`. NAME is the jar name
 * and the DB `servicePath`, so a new microservice is one env line. Start-up fails on any other
 * `SERVICE_*` key (a misspelled name can't misroute quietly), on `SERVICE_DEFAULT_URL` (the core
 * is always `CORE_URL`), and on an address that isn't an http(s) base URL.
 */
export const serviceEnvSchema = z
  .record(z.string(), z.string().optional())
  .transform((vars, ctx) => {
    const services: Record<string, string> = {};
    for (const [key, raw] of Object.entries(vars)) {
      if (!key.startsWith("SERVICE_")) continue;
      const name = SERVICE_ENV_KEY.exec(key)?.[1]?.toLowerCase();
      const address = (raw ?? "").trim();
      const problem = !name
        ? `${key} is not recognised; use SERVICE_<NAME>_URL`
        : name === DEFAULT_SERVICE
          ? `${key} is reserved: the core is CORE_URL`
          : !isHttpBaseUrl(address)
            ? `${key} must be an http(s):// base URL`
            : undefined;
      if (problem) ctx.addIssue({ code: "custom", path: [key], message: problem });
      else if (name) services[name] = trimSlashes(address);
    }
    return services;
  });
