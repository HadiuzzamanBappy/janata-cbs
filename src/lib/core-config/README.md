# Core Configuration (`@/lib/core-config`)

Every app setting, read from the environment once and checked. It keeps a hard line between
settings safe for the browser and server-only secrets (the core URL, Redis, microservice URLs,
the cache token).

## What it contains

```text
src/lib/core-config/
├── client.ts    # clientConfig: NEXT_PUBLIC_* settings, routes, formats, storage keys (browser-safe)
├── env.ts       # env + serviceEnv: the server environment, checked at start-up ('server-only')
├── server.ts    # serverConfig + the service registry (SERVICES, resolveService) ('server-only')
├── theme.ts     # accent colour presets and the theme cookie
└── index.ts     # entry point: client.ts and theme.ts only, never env.ts or server.ts
```

## How a key reaches the app

```text
.env / .env.local
  ├─ server keys ───── envSchema ─────── env.ts ──── serverConfig (server.ts)
  ├─ SERVICE_<NAME>_URL ─ serviceEnvSchema ─ env.ts ── SERVICES (server.ts)
  └─ NEXT_PUBLIC_* ─── publicEnvSchema ── client.ts ─ clientConfig ─┐
                                                                     └─ spread into serverConfig
```

Each key is defined, checked and given its default once, in `src/lib/data-schemas/env-schema.ts`.

- **Server keys** are checked when the server starts. A bad value stops it with a clear error.
- **`NEXT_PUBLIC_*` keys** are built into the code by `pnpm build`, so a bad value fails the build.
  Changing one needs a rebuild (with Docker: `docker compose up -d --build`).

## How to use

In client components and shared code:

```typescript
import { clientConfig } from "@/lib/core-config";

const timeoutMin = clientConfig.logoutTime;
const proxyEndpoint = clientConfig.routes.api.proxy; // "/api/proxy"
const maxTabs = clientConfig.workbench.maxOpenTabs;
```

In server components, Server Actions and API routes:

```typescript
import { resolveService, serverConfig } from "@/lib/core-config/server";

const coreUrl = serverConfig.core.url;
const urm = resolveService("finxurm"); // { name, address } or undefined
```

`serverConfig` includes `clientConfig`, so server code needs only this one import.

> **Security guard:** `server.ts` and `env.ts` start with `import "server-only"`, so a client import
> fails the build, and `pnpm verify:layers` rejects any `"use client"` file that imports
> `@/lib/core-config/server`.

## Adding a setting

**A server setting or secret:**

1. Add it to `envSchema` in `src/lib/data-schemas/env-schema.ts`, with its check and default.
2. Read it in `env.ts` (`process.env.YOUR_KEY`).
3. Expose it in `serverConfig` (`server.ts`) under its group (`core`, `redis`, `auth`).
4. Add it to `.env.example` with a one-line comment.

**A browser setting that differs per deployment:**

1. Add `NEXT_PUBLIC_YOUR_KEY` to `publicEnvSchema` in `env-schema.ts`.
2. Read it in `client.ts`, written out in full (`process.env.NEXT_PUBLIC_YOUR_KEY`): Next.js only
   builds in keys it can see.
3. Expose it in `clientConfig`.
4. Add it to `.env.example`, and as a build arg in `docker-compose.yml` and the `Dockerfile`.

**A fixed value** (a route, a storage key, a format) goes straight into `client.ts`.

**A microservice** needs no code: add one env line, `SERVICE_<NAME>_URL`, where NAME is the jar
name and the DB `servicePath`, then restart.

```env
SERVICE_FINXURM_URL=http://localhost:8282/finxurm   # base URL; the BFF POSTs to base URL + /transaction
```

`default` is reserved for the core (`CORE_URL`). Start-up fails on any other `SERVICE_*` key, on
`SERVICE_DEFAULT_URL` and on an address that isn't an http(s) base URL. Trailing slashes are
stripped.

## Verification

```bash
pnpm verify:config
```
