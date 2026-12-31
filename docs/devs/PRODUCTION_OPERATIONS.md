# Production Operations

What to configure before go-live, and what to do after it: clearing the spec cache through the API, handling a Redis outage, unlocking a user, adding a microservice, and checking a release. Every command here exists in the repository; nothing on this page needs a code change.

---

## 1. Production settings

Set these in the server environment (never commit real values):

| Variable                  | Production value                           | Why                                                                                                                                                                        |
| ------------------------- | ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DATA_SOURCE`             | `rest`                                     | Live Java core over REST at `CORE_URL`. `static` is the offline mock. A leftover `grpc` is refused at start-up.                                                            |
| `CORE_URL`                | the core's http(s) base URL                | Required with `rest`: anything that isn't an `http(s)://` URL is refused at start-up. The app adds `/auth/login`, `/auth/logout` and `/transaction`.                       |
| `CLIENT_ID`               | your channel name                          | Sent as `channel` in every request; the core stamps it in each record's audit (`inputChannel`, `authChannel`). Default `web-client`.                                       |
| `CACHE_ENABLED`           | `true`                                     | Sessions, login limits and the spec cache live in Redis, so they survive restarts and are shared between instances.                                                        |
| `REDIS_URL`               | your Redis                                 | Required when the cache is on.                                                                                                                                             |
| `CACHE_INVALIDATE_TOKEN`  | long random value (`openssl rand -hex 32`) | Enables `DELETE /api/cache`. Empty = the endpoint is disabled.                                                                                                             |
| `USE_HTTPS`               | `true` if users reach the app over HTTPS   | Marks the session cookie `Secure`. Leave `false` only on plain-HTTP networks.                                                                                              |
| `LOGIN_LIMIT`             | for example `5`                            | Failed sign-on attempts allowed per sign-on name per 60 s.                                                                                                                 |
| `NEXT_PUBLIC_LOGOUT_TIME` | minutes, for example `10`                  | Idle sign-out for a user whose login reply has no `timeOutMinutes` (the core's value wins); the server session lasts one minute longer.                                    |
| `LOG_LEVEL`               | `info` or `warn`                           | Logs are JSON lines on stdout / stderr in production; PII is masked.                                                                                                       |
| `SERVICE_<NAME>_URL`      | one per microservice (see §6)              | Routes requests whose `servicePath` is NAME. Without it, those requests fail with `503`.                                                                                   |
| `NODE_EXTRA_CA_CERTS`     | path to your internal CA's PEM file        | Only if `CORE_URL` or a service uses https with a certificate from an internal CA (mount the file into the container). Without it every call fails as unreachable (`503`). |

The server checks these when it starts. A missing or bad value is logged as `Failed to prepare server` with the key and the reason, and every request then answers `500` until the value is fixed and the app restarted.

> [!IMPORTANT]
> Run **one** instance if Redis is optional for you. With several instances behind a load balancer, Redis must be up: without it, sessions exist only in the instance that created them.

---

## 2. Clearing the spec cache (API endpoint)

The app caches form, model and inquiry configs for `SPEC_TTL_SECONDS` (default 1 h) and menus for `MENU_TTL_SECONDS` (default 10 min).

**You don't need to clear it** after saving a config in the app's own designers (`FORM.CONFIG` / `FC`, `MODEL.CONFIG` / `MC`, `INQUIRY.CONFIG` / `IC`, `MENU.DESIGN` / `MD`), which invalidate automatically, or after a Redis outage, because the app flushes specs when Redis reconnects.

**Clear it** when a config or menu was changed **directly in the Java core**, so operators see the change before the TTL runs out.

```bash
# One ID prefix: every form, model, inquiry and menu key whose ID starts with ACCOUNT
curl -X DELETE "https://<host>/api/cache?control=ACCOUNT" -H "x-cache-token: $CACHE_INVALIDATE_TOKEN"

# The main menu
curl -X DELETE "https://<host>/api/cache?control=ADMIN" -H "x-cache-token: $CACHE_INVALIDATE_TOKEN"

# Everything cached: every spec and menu key
curl -X DELETE "https://<host>/api/cache" -H "x-cache-token: $CACHE_INVALIDATE_TOKEN"
```

PowerShell: `Invoke-RestMethod -Method Delete -Uri "https://<host>/api/cache?control=ACCOUNT" -Headers @{ "x-cache-token" = $env:CACHE_INVALIDATE_TOKEN }`

The reply is in the core's format (`status`, `statusCode`, `message`, `data`):

| HTTP  | `statusCode`      | Meaning                                                                                                                |
| ----- | ----------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `200` | `200`             | Done. `data` is `{ removed, control }`: `removed` is the number of keys deleted (`0` is normal if nothing was cached). |
| `401` | `404` (`FOURZ4`)  | Wrong or missing `x-cache-token`.                                                                                      |
| `403` | `422` (`FOURZ22`) | The endpoint is disabled: `CACHE_INVALIDATE_TOKEN` isn't set.                                                          |
| `400` | `400` (`FOURZ0`)  | Invalid `control` (empty, or longer than 64 characters).                                                               |
| `500` | `500` (`FIVEZ0`)  | The keys couldn't be deleted; the log has the cause.                                                                   |

Clearing **never** signs anyone out: it deletes only `spec:*` and `menu:*`, never sessions (`sess:`, `user:sess:`) or login counters (`rl:`). Every call is logged with the caller's IP.

From a shell with dev dependencies installed (the `cache:*` scripts run through `tsx`, a dev dependency) and `REDIS_URL` / `REDIS_KEY_PREFIX` exported: `pnpm cache:clear` does the same as "everything". `pnpm cache:inspect` lists **all** keys, sessions included, so treat its output as sensitive. On a production install without dev dependencies, use the API endpoint above or `redis-cli`.

---

## 3. When Redis is down

Nothing breaks for operators. What changes:

|             | Redis up                               | Redis down                                                                             |
| ----------- | -------------------------------------- | -------------------------------------------------------------------------------------- |
| Screens     | specs served from cache                | every spec read goes to the core (slower, still correct)                               |
| Sessions    | in Redis, shared by all instances      | in the memory of the instance that handled the sign-on; lost if that instance restarts |
| Login limit | shared counter in Redis                | per-instance counter in memory                                                         |
| Logs        | `[REDIS] Redis connected successfully` | one `[REDIS] Redis unavailable, failing open: …` warning                               |

Recovery is automatic: when Redis reconnects, sessions created during the outage move back to Redis on their next request, and stale specs are flushed. Nothing to restart.

There is no health endpoint. Monitor Redis itself, and alert on the `Redis unavailable` log line.

---

## 4. A user is locked out after failed sign-ons

The block lasts 60 seconds from the first failed attempt, and the sign-on page shows the remaining time (`FOURZ19`, user disabled, with the seconds in the message). A successful sign-on resets the counter. To unlock at once (Redis up):

```bash
redis-cli DEL "cbs:rl:login:<SIGN-ON NAME IN UPPERCASE>"   # "cbs" = REDIS_KEY_PREFIX
```

With Redis down the counter is in the app's memory, so wait out the 60 seconds.

> [!NOTE]
> Password change isn't available yet: the REST core has no endpoint for it, so `/api/change-password` answers `FIVEZ3` (service unavailable) and sends nothing to the core. The core doesn't send `initLogin` yet either, so no user is forced to the password-change page.

Repeated lockouts of the same sign-on name can mean someone is guessing that user's password: check the `AUTH_API` warnings for the source IPs.

---

## 5. Rotating the cache token

1. Generate a new value and set `CACHE_INVALIDATE_TOKEN` in the server environment.
2. Restart the app (configuration is read at start-up).
3. Update whatever calls `DELETE /api/cache` (scripts, CI jobs).

---

## 6. Adding a microservice

A request goes to the service named by its `servicePath` (from the model, form or inquiry config). Empty or `default` is the core at `CORE_URL`. For any other service, set one line, the service's http(s) base URL, and restart. Every service gets the same REST request as the core, POSTed as JSON to base URL + `/transaction` with the core login token (Bearer):

```env
# NAME = jar name = DB servicePath (letters and digits, any case)
SERVICE_FINXURM_URL=http://localhost:8282/finxurm   # base URL, without /transaction; trailing slashes stripped
```

Outside the offline mock, the start-up log shows the routing table, one JSON line with context `CORE`: `"message":"Services: default → http://172.18.18.66:8080/finx, finxurm → http://localhost:8282/finxurm"`.

| Symptom                                                                                            | Cause                                                                                       |
| -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| Every request answers 500; the start-up log shows `SERVICE_X is not recognised`                    | A leftover or misspelled key, for example the retired `SERVICE_URM_BASE_URL`                |
| Every request answers 500; the start-up log shows `SERVICE_X_URL must be an http(s)://…`           | A bad address, such as a missing scheme or a leftover gRPC `host:port`                      |
| Every request answers 500; the start-up log shows `SERVICE_DEFAULT_URL is reserved`                | The core is always `CORE_URL`; remove the line                                              |
| Screen error `Service "finxurm" is not available` (`FIVEZ3`) and a `No route for service` log line | No `SERVICE_FINXURM_URL` line                                                               |
| `Service "finxurm" is unreachable` or `timed out` (`FIVEZ3`)                                       | The jar is down, or slower than `CORE_TIMEOUT_MS`                                           |
| `returned HTTP … without a CBS response` (`FIVEZ0`)                                                | The jar answered, but not with the core's envelope (`status`, `statusCode`, `timestamp`, …) |

Login always goes to the core. Spec reads (forms, models, inquiries) from a microservice are not cached.

---

## 7. Checking a release

- Before deploying: `pnpm lint`, `pnpm typecheck`, `pnpm verify:all` and `pnpm build`.
- Against a staging core, with dev dependencies installed: `TEST_USERNAME=… TEST_PASSWORD=… pnpm verify:api` (credentials only from the environment). It reads `.env.local` itself, so it signs on at the `CORE_URL` set there. It is read-only: it signs on, reads the main menu, lists, a new ID, optionally one screen's model and form (`TEST_SCREEN`) and one inquiry (`TEST_INQUIRY`), checks that a refused token comes back with a sign-in failure code (category `AUTHENTICATION`), signs out, and checks that `http://localhost:3000/api/proxy` answers 401 without a session when `pnpm dev` is running.
- By hand: sign on, open a form and an inquiry, pop a screen out and dock it back, and sign on as a record's inputter to confirm Authorize is disabled.

---

## 8. Deploying with Docker Compose

The repository includes `Dockerfile`, `.dockerignore`, and `docker-compose.yml` (using `output: "standalone"` in `next.config.ts`). Compose runs two isolated containers on the shared external `finx-network` (it must already exist: `docker network create finx-network`):

- `web` (`cbs-web`, image `cbs:web`) — Next.js production server on host port `8181` (container port `3000`), reading runtime configuration from `.env` and connecting to `redis://redis:6379`.
- `redis` (`cbs-redis`) — `redis:7-alpine` with persistent volume `cbs-redis-data` and **no host port `6379` published**, keeping it isolated from any existing Redis on the host.

> [!NOTE]
> The `Dockerfile` build stage sets `DATA_SOURCE=static` and `CACHE_ENABLED=false` only for `pnpm build` so `src/lib/core-config/server.ts` does not require a live `CORE_URL` at image build time. At runtime, `web` uses your `.env` values.
>
> The `NEXT_PUBLIC_*` values are the exception: they are built into the browser code. Compose passes them from `.env` to the build as build args, so after changing one, rebuild with `docker compose up -d --build`. A restart alone keeps the old values in the browser.

### First-time setup on the server

```bash
git clone <repo-url> janata-cbs
cd janata-cbs
cp .env.example .env   # set DATA_SOURCE=rest, CORE_URL, CACHE_ENABLED=true, CACHE_INVALIDATE_TOKEN, etc.
docker compose up -d --build
```

> [!IMPORTANT]
> Inside Docker, `localhost` refers to the container itself, not the host machine. In `.env`, use real host IPs (or `host.docker.internal` if a service runs on the same Docker host) for `CORE_URL` and `SERVICE_<NAME>_URL`.

### Everyday Docker commands

| Task                               | Command                                    |
| ---------------------------------- | ------------------------------------------ |
| Check container status             | `docker compose ps`                        |
| Stream app logs                    | `docker compose logs -f web`               |
| Stream Redis logs                  | `docker compose logs -f redis`             |
| Update after `git pull`            | `git pull && docker compose up -d --build` |
| Stop and remove containers         | `docker compose down`                      |
| Run `redis-cli` inside `cbs-redis` | `docker compose exec redis redis-cli ping` |
