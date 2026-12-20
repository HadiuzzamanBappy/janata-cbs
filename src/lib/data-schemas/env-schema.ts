/**
 * The environment, checked once: a missing or bad value stops the app with a clear error instead
 * of failing later. `envSchema` holds the server's keys, `serviceEnvSchema` the microservices and
 * `publicEnvSchema` the `NEXT_PUBLIC_*` keys built into the browser code. Keys and sections follow
 * `.env.example`.
 */

import { z } from "zod";
import { DEFAULT_SERVICE } from "./common-schema";

/**
 * Every value trimmed once, and a blank one (`KEY=` in a `.env` file) treated as not set, so
 * every key falls back to its default the same way.
 */
function trimmedVars(vars: unknown): unknown {
  if (!vars || typeof vars !== "object") return vars;
  return Object.fromEntries(
    Object.entries(vars).flatMap(([key, value]) => {
      const trimmed = typeof value === "string" ? value.trim() : value;
      return trimmed === "" ? [] : [[key, trimmed]];
    }),
  );
}

/** `true` / `1` or `false` / `0` (any case); anything else fails. */
const booleanEnv = (defaultValue: boolean) =>
  z.stringbool({ truthy: ["true", "1"], falsy: ["false", "0"] }).default(defaultValue);

/** A whole number above zero. */
const positiveInt = (defaultValue: number) =>
  z.coerce.number().int().positive().default(defaultValue);

const trimSlashes = (url: string) => url.replace(/\/+$/, "");

/** The log levels, least to most severe: a level writes itself and every level after it. */
export const logLevelSchema = z.enum(["debug", "info", "warn", "error"]);
export type LogLevel = z.infer<typeof logLevelSchema>;

/** An http(s) base URL the BFF can POST to (it adds `/auth/…` or `/transaction`). */
function isHttpBaseUrl(address: string): boolean {
  return /^https?:\/\//i.test(address) && URL.canParse(address);
}

export const envSchema = z.preprocess(
  trimmedVars,
  z
    .object({
      // Runtime (`NODE_ENV` is set by Next.js, not in `.env.example`)
      NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
      /** Checked here; read by `core-logger`, where missing = `debug` in development, `info` in production. */
      LOG_LEVEL: logLevelSchema.optional(),
      DATA_SOURCE: z.enum(["rest", "static"]).default("rest"),

      // Security
      LOGIN_LIMIT: positiveInt(3),
      USE_HTTPS: booleanEnv(false),

      // Core
      CORE_URL: z.string().default("").transform(trimSlashes),
      CORE_TIMEOUT_MS: positiveInt(8000),
      CLIENT_ID: z.string().default("web-client"),

      // Cache (Redis)
      CACHE_ENABLED: booleanEnv(true),
      /** Required when the cache is on: no default, so a forgotten URL stops start-up. */
      REDIS_URL: z.string().default(""),
      REDIS_KEY_PREFIX: z.string().default("cbs"),
      CACHE_COOLDOWN_MS: z.coerce.number().int().nonnegative().default(5000),
      MENU_TTL_SECONDS: positiveInt(600),
      SPEC_TTL_SECONDS: positiveInt(3600),
      /** Empty = `/api/cache` is turned off. */
      CACHE_INVALIDATE_TOKEN: z.string().default(""),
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
          message:
            "REDIS_URL must be set to a redis:// or rediss:// URL when CACHE_ENABLED is true",
        });
      }
    }),
);
export type Env = z.infer<typeof envSchema>;

const SERVICE_ENV_KEY = /^SERVICE_([A-Z0-9]+)_URL$/;

/**
 * Collects every `SERVICE_<NAME>_URL` into `{ name (lowercase): base URL }`. NAME is the jar name
 * and the DB `servicePath`, so a new microservice is one env line. Start-up fails on any other
 * `SERVICE_*` key (a misspelled name can't misroute quietly), on `SERVICE_DEFAULT_URL` (the core
 * is always `CORE_URL`), and on an address that isn't an http(s) base URL, an empty one included.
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

/**
 * The `NEXT_PUBLIC_*` keys, parsed in `core-config/client.ts` for the browser and the server
 * alike. `pnpm build` builds them into the code, so a bad value fails the build.
 */
export const publicEnvSchema = z.preprocess(
  trimmedVars,
  z.object({
    NEXT_PUBLIC_APP_KEY: z.string().default("cbs"),
    NEXT_PUBLIC_CENTRAL_BRANCH: z.string().default("JB9999"),
    NEXT_PUBLIC_LOGOUT_TIME: positiveInt(10),
    NEXT_PUBLIC_LOOKUP_PAGE_SIZE: positiveInt(1000),
    NEXT_PUBLIC_MAX_OPEN_TABS: positiveInt(15),
  }),
);
