import "server-only";
import { type Env, envSchema, serviceEnvSchema } from "@/lib/data-schemas";

/** The server's environment, checked once at start-up (`envSchema`). Server code only. */
export const env: Env = envSchema.parse({
  NODE_ENV: process.env.NODE_ENV,
  LOG_LEVEL: process.env.LOG_LEVEL,
  DATA_SOURCE: process.env.DATA_SOURCE,

  LOGIN_LIMIT: process.env.LOGIN_LIMIT,
  USE_HTTPS: process.env.USE_HTTPS,

  CORE_URL: process.env.CORE_URL,
  CORE_TIMEOUT_MS: process.env.CORE_TIMEOUT_MS,
  CLIENT_ID: process.env.CLIENT_ID,

  CACHE_ENABLED: process.env.CACHE_ENABLED,
  REDIS_URL: process.env.REDIS_URL,
  REDIS_KEY_PREFIX: process.env.REDIS_KEY_PREFIX,
  CACHE_COOLDOWN_MS: process.env.CACHE_COOLDOWN_MS,
  MENU_TTL_SECONDS: process.env.MENU_TTL_SECONDS,
  SPEC_TTL_SECONDS: process.env.SPEC_TTL_SECONDS,
  CACHE_INVALIDATE_TOKEN: process.env.CACHE_INVALIDATE_TOKEN,
});

/**
 * Microservices from `SERVICE_<NAME>_URL` as `{ name (lowercase): base URL }`. Checked at
 * start-up, so a misspelled or leftover `SERVICE_*` key stops the app instead of misrouting.
 */
export const serviceEnv: Readonly<Record<string, string>> = serviceEnvSchema.parse({
  ...process.env, // a plain copy: Zod's record check rejects the process.env object itself
});
