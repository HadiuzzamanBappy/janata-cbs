import "server-only";
import { type Env, envSchema, serviceEnvSchema } from "@/lib/data-schemas";

export type { Env };
export { envSchema };

/**
 * Validated runtime server environment configuration.
 * Protected by `import "server-only"`.
 */
export const env: Env = envSchema.parse({
  NODE_ENV: process.env.NODE_ENV,
  LOG_LEVEL: process.env.LOG_LEVEL,
  DATA_SOURCE: process.env.DATA_SOURCE,

  LOGIN_LIMIT: process.env.LOGIN_LIMIT,
  USE_HTTPS: process.env.USE_HTTPS,

  GRPC_HOST: process.env.GRPC_HOST,
  GRPC_USE_TLS: process.env.GRPC_USE_TLS,
  GRPC_TIMEOUT_MS: process.env.GRPC_TIMEOUT_MS,
  GRPC_FINANCIAL_TRANSACTION_TYPES: process.env.GRPC_FINANCIAL_TRANSACTION_TYPES,
  CLIENT_ID: process.env.CLIENT_ID,

  CORE_URL: process.env.CORE_URL,
  CORE_TIMEOUT_MS: process.env.CORE_TIMEOUT_MS,

  REDIS_URL: process.env.REDIS_URL,
  REDIS_KEY_PREFIX: process.env.REDIS_KEY_PREFIX,
  CACHE_ENABLED: process.env.CACHE_ENABLED,
  CACHE_COOLDOWN_MS: process.env.CACHE_COOLDOWN_MS,
  CACHE_INVALIDATE_TOKEN: process.env.CACHE_INVALIDATE_TOKEN,
  MENU_TTL_SECONDS: process.env.MENU_TTL_SECONDS,
  SPEC_TTL_SECONDS: process.env.SPEC_TTL_SECONDS,

  NEXT_PUBLIC_APP_KEY: process.env.NEXT_PUBLIC_APP_KEY,
  NEXT_PUBLIC_CENTRAL_BRANCH: process.env.NEXT_PUBLIC_CENTRAL_BRANCH,
  NEXT_PUBLIC_LOGOUT_TIME: process.env.NEXT_PUBLIC_LOGOUT_TIME,
  NEXT_PUBLIC_LOOKUP_PAGE_SIZE: process.env.NEXT_PUBLIC_LOOKUP_PAGE_SIZE,
});

/**
 * Microservices from `SERVICE_<NAME>_URL` as `{ name (lowercase): address }`. Validated at
 * start-up, so a misspelled or leftover `SERVICE_*` key stops the app instead of misrouting.
 */
export const serviceEnv: Readonly<Record<string, string>> = serviceEnvSchema.parse({
  ...process.env, // a plain copy: Zod's record check rejects the process.env object itself
});
