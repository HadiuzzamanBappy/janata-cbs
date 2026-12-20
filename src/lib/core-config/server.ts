import "server-only";
import { DEFAULT_SERVICE, envSchema, serviceEnvSchema } from "@/lib/data-schemas";
import { clientConfig } from "./client";

/*
 * The environment, checked once: `envSchema` lists every server key and its default,
 * `serviceEnvSchema` every `SERVICE_<NAME>_URL`. `src/instrumentation.ts` loads this file when the
 * server starts, so a bad value is refused there (see that file). Both read a plain copy of
 * `process.env`: Zod's checks reject the `process.env` object itself.
 */
const env = envSchema.parse({ ...process.env });
/** Microservices as `{ name (lowercase): base URL }`; a misspelled `SERVICE_*` key is refused. */
const serviceEnv = serviceEnvSchema.parse({ ...process.env });

interface ServiceDef {
  readonly name: string;
  /** The REST base URL; the BFF adds `/transaction`. */
  readonly address: string;
}

/** Service registry: the core (`default`, at `CORE_URL`) plus every `SERVICE_<NAME>_URL` base URL. */
export const SERVICES: ReadonlyMap<string, ServiceDef> = new Map<string, ServiceDef>([
  [DEFAULT_SERVICE, { name: DEFAULT_SERVICE, address: env.CORE_URL }],
  ...Object.entries(serviceEnv).map(([name, address]) => [name, { name, address }] as const),
]);

/**
 * Service name for a `servicePath`, lowercase as `SERVICE_<NAME>_URL` registers it. The envelope's
 * `servicePath` is always a trimmed name (`default` when the browser sends none).
 */
export function serviceNameOf(servicePath: string): string {
  return servicePath.toLowerCase();
}

/** The registered service for a `servicePath`, or `undefined` (never a silent fallback to the core). */
export function resolveService(servicePath: string): ServiceDef | undefined {
  return SERVICES.get(serviceNameOf(servicePath));
}

/**
 * The server's own settings, from the checked environment. Settings the browser shares (routes,
 * cookie and storage names, `NEXT_PUBLIC_*`) stay in `clientConfig`. Server code only.
 */
export const serverConfig = {
  // Runtime
  isDev: env.NODE_ENV === "development",
  dataSource: env.DATA_SOURCE,
  /** Mark the session cookie Secure (ignored in development). */
  useHttps: env.USE_HTTPS,

  // Core
  core: {
    url: env.CORE_URL,
    timeoutMs: env.CORE_TIMEOUT_MS,
    channel: env.CLIENT_ID,
  },

  // Cache (Redis)
  redis: {
    url: env.REDIS_URL,
    keyPrefix: env.REDIS_KEY_PREFIX,
    enabled: env.CACHE_ENABLED,
    cooldownMs: env.CACHE_COOLDOWN_MS,
    invalidateToken: env.CACHE_INVALIDATE_TOKEN,
    menuTtlSeconds: env.MENU_TTL_SECONDS,
    specTtlSeconds: env.SPEC_TTL_SECONDS,
    cacheKeys: {
      formSpec: (id: string) => `spec:form:${id}`,
      modelSpec: (id: string) => `spec:model:${id}`,
      inquirySpec: (id: string) => `spec:enq:${id}`,
      menu: (target: string) => `menu:${target}`,
      session: (id: string) => `sess:${id}`,
      userSession: (userId: string) => `user:sess:${userId}`,
      rateLimit: (key: string) => `rl:${key}`,
    },
  },

  // Login and session
  auth: {
    /** Login attempts allowed per username within `rateLimitWindowSec`; a success clears the count. */
    loginLimit: env.LOGIN_LIMIT,
    rateLimitWindowSec: 60,
    /** One minute past the idle logout, so the browser's own logout comes first. */
    sessionMaxAgeSeconds: (clientConfig.logoutTime + 1) * 60,
  },
} as const;
