# Core Configuration (`@/lib/core-config`)

Every app setting, read from the environment once and checked. It keeps a hard line between
settings safe for the browser and server-only secrets (the core URL, Redis, microservice URLs,
the cache token).

## What it contains

```text
src/lib/core-config/
├── client.ts    # clientConfig: NEXT_PUBLIC_* settings, routes, formats, storage keys (browser-safe)
├── server.ts    # the server environment (checked at start-up), serverConfig and the service
│                #   registry (SERVICES, resolveService) ('server-only')
├── theme.ts     # accent colour presets
└── index.ts     # entry point: client.ts and theme.ts only, never server.ts
```

## How a key reaches the app

```text
.env / .env.local
  ├─ server keys ───── envSchema ──────── server.ts ── serverConfig
  ├─ SERVICE_<NAME>_URL ─ serviceEnvSchema ─ server.ts ── SERVICES
  └─ NEXT_PUBLIC_* ─── publicEnvSchema ── client.ts ─ clientConfig
```

Each key is defined, checked and given its default once, in `src/lib/data-schemas/env-schema.ts`.

- **Server keys** are checked when the server starts: `src/instrumentation.ts` loads `server.ts`.
  A missing or bad value is logged as `Failed to prepare server` with the key and the reason, and
  every request then answers 500 until the value is fixed and the server restarted. `server.ts`
  reads the whole environment, so a key in `envSchema` needs no other line.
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

`serverConfig` holds only the server's own settings. Server code that needs a route, a cookie name
or a `NEXT_PUBLIC_*` setting imports `clientConfig` too: each setting has one name.

> **Security guard:** `server.ts` starts with `import "server-only"`, so a client import
> fails the build, and `pnpm verify:layers` rejects any `"use client"` file that imports
> `@/lib/core-config/server`.

## Adding a setting

**A server setting or secret:**

1. Add it to `envSchema` in `src/lib/data-schemas/env-schema.ts`, with its check and default.
2. Expose it in `serverConfig` (`server.ts`) under its group (`core`, `redis`, `auth`).
3. Add it to `.env.example` with a one-line comment.

**A browser setting that differs per deployment:**

1. Add `NEXT_PUBLIC_YOUR_KEY` to `publicEnvSchema` in `env-schema.ts`.
2. Read it in `client.ts`, written out in full (`process.env.NEXT_PUBLIC_YOUR_KEY`): Next.js only
   builds in keys it can see.
3. Expose it in `clientConfig`.
4. Add it to `.env.example`, and as a build arg in `docker-compose.yml` and the `Dockerfile`.

**A fixed value** goes straight into `client.ts` (a route, a format, a cookie, storage or channel
name, all under `storage`) or, if only the server reads it, into `serverConfig`.

**A microservice** needs no code: add one env line, `SERVICE_<NAME>_URL`, where NAME is the jar
name and the DB `servicePath`, then restart.

```env
SERVICE_FINXURM_URL=http://localhost:8282/finxurm   # base URL; the BFF POSTs to base URL + /transaction
```

`default` is reserved for the core (`CORE_URL`). Start-up refuses any other `SERVICE_*` key,
`SERVICE_DEFAULT_URL` and an address that isn't an http(s) base URL. Trailing slashes are
stripped.

## Verification

```bash
pnpm verify:config
```
