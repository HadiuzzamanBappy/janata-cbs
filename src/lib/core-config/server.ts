import "server-only";
import { DEFAULT_SERVICE } from "@/lib/data-schemas";
import { clientConfig } from "./client";
import { env, serviceEnv } from "./env";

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

/** Service name for a `servicePath`: trimmed, lowercase, empty = the core. */
export function serviceNameOf(servicePath?: string | null): string {
  return servicePath?.trim().toLowerCase() || DEFAULT_SERVICE;
}

/** The registered service for a `servicePath`, or `undefined` (never a silent fallback to the core). */
export function resolveService(servicePath?: string | null): ServiceDef | undefined {
  return SERVICES.get(serviceNameOf(servicePath));
}

/**
 * Complete Server-Only Application Configuration.
 * Composes isomorphic client constants with validated server-only runtime secrets and infrastructure configs.
 * Protected by `import "server-only"`.
 */
export const serverConfig = {
  ...clientConfig,

  // 1. Application & Runtime Mode
  nodeEnv: env.NODE_ENV,
  isDev: env.NODE_ENV === "development",
  logLevel: env.LOG_LEVEL,
  dataSource: env.DATA_SOURCE,

  // 2. Security & Authentication
  loginLimit: env.LOGIN_LIMIT,
  useHttps: env.USE_HTTPS,

  // 3. Core Banking Engine (REST)
  core: {
    url: env.CORE_URL,
    timeoutMs: env.CORE_TIMEOUT_MS,
    channel: env.CLIENT_ID,
  },

  // 4. Caching Layer (Redis)
  redis: {
    url: env.REDIS_URL,
    keyPrefix: env.REDIS_KEY_PREFIX,
    enabled: env.CACHE_ENABLED,
    cooldownMs: env.CACHE_COOLDOWN_MS,
    invalidateToken: env.CACHE_INVALIDATE_TOKEN,
    menuTtlSeconds: env.MENU_TTL_SECONDS,
    specTtlSeconds: env.SPEC_TTL_SECONDS,
    defaultTtlSeconds: 86400,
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

  // 5. Server Session Invariants
  auth: {
    ...clientConfig.auth,
    loginLimit: env.LOGIN_LIMIT,
    sessionMaxAgeSeconds: (env.NEXT_PUBLIC_LOGOUT_TIME + 1) * 60,
  },
} as const;
