# Running Publy

Publy stays a simple product: upload software, Publy analyzes/builds/runs it, share one `/p/<slug>` URL. This document covers local development and a portable production/beta layout. It does not target a specific cloud.

## Local development

```text
PUBLY_ENV=development

Frontend    http://localhost:3000
Backend     http://localhost:4000
PostgreSQL  127.0.0.1:5432  (Docker Compose, not public)
User apps   Docker containers on publy-runtime, ports bound to 127.0.0.1
Public URL  http://localhost:3000/p/<slug>
```

### Prerequisites

- Node.js 20+
- pnpm (backend + CLI) and npm (frontend)
- Docker Desktop (Linux container engine)
- PostgreSQL 16 via Compose

```powershell
docker version
docker compose up -d postgres
```

Copy `backend/.env.example` → `backend/.env` and `frontend/.env.example` → `frontend/.env.local` if you want local overrides.

```
DATABASE_URL=postgresql://publy:publy@127.0.0.1:5432/publy
FRONTEND_ORIGIN=http://localhost:3000
SESSION_SECRET=dev-only-session-secret-change-me
```

```powershell
pnpm --prefix backend install
pnpm --prefix backend migrate
pnpm --prefix backend dev

# another terminal
npm --prefix frontend install
$env:PUBLY_API_ORIGIN = "http://localhost:4000"
npm --prefix frontend run dev
```

Health:

```powershell
curl.exe http://localhost:4000/health
curl.exe http://localhost:4000/ready
curl.exe http://localhost:3000/health
```

`/health` is process liveness (the Node process is up). `/ready` is traffic readiness: PostgreSQL `SELECT 1`, upload/generated directories writable, and in-memory registries hydrated. `/ready` does **not** scan Docker. Web `GET /health` only confirms the Next.js process.

Open `http://localhost:3000/signup`, then publish with `publy login` and `publy publish`. Public apps are always `http://localhost:3000/p/<slug>` — never `localhost:3100`.

## Production / beta

```text
Internet
  → Caddy (:80/:443, TLS, WebSockets)
      → publy-web     (internal)
           → /api/publy/*  → publy-api
           → /p/<slug>     → publy-api /proxy/<slug> → user containers
      → publy-api     (internal)
           → PostgreSQL     (internal network only)
           → storage volume
           → host Docker engine (socket)
                → user application containers on publy-runtime
```

Do not publish PostgreSQL, the Docker socket, or user-app ports (`3100+`) to the internet. `/p/<slug>` is the public publishing interface.

Production HTTPS is terminated by **Caddy**. Only Caddy publishes ports 80 and 443. Operator runbook: [production.md](production.md).

### Required environment

Copy `.env.production.example` to `.env.production` (gitignored).

| Variable | Purpose |
| --- | --- |
| `PUBLY_ENV` / `NODE_ENV` | `production` |
| `PUBLY_PUBLIC_URL` | `https://publy.example.com` (https origin only, not localhost) |
| `PUBLY_DOMAIN` | Hostname only, e.g. `publy.example.com` |
| `CADDY_EMAIL` | Let's Encrypt account email |
| `FRONTEND_ORIGIN` | Same origin for credentialed CORS |
| `SESSION_SECRET` | Required, ≥ 32 characters |
| `POSTGRES_USER` / `POSTGRES_PASSWORD` / `POSTGRES_DB` | Database role |
| `DATABASE_URL` | Set automatically in Compose from the Postgres service |
| `PUBLY_MAX_CONCURRENT_BUILDS` | In-process Docker build slots (default `1`, this host only) |
| `PUBLY_BUILD_TIMEOUT_SECONDS` | Abort a Docker build after N seconds (default `600`) |
| `PUBLY_RUNTIME_MEMORY_LIMIT` | `docker run --memory` for user apps (default `512m`) |
| `PUBLY_RUNTIME_CPU_LIMIT` | `docker run --cpus` for user apps (default `0.5`) |

Aliases: `PUBLIC_APP_BASE_URL` = `PUBLY_PUBLIC_URL`. CLI: `PUBLY_API_URL` (API origin), `PUBLY_PUBLIC_URL` (share origin).

Frontend image build args: `NEXT_PUBLIC_SITE_URL` (public origin) and `PUBLY_API_ORIGIN` (`http://api:4000` inside Compose).

### Persistent volumes

| Volume | Contents | Class |
| --- | --- | --- |
| `publy_postgres` | Users, projects, deployments, logs, activity, sessions, plans | DATABASE PERSISTENT |
| `publy_storage` (`PUBLY_STORAGE_PATH`) | `uploads/` ZIPs + extracts; `generated/` Dockerfiles | FILE SYSTEM PERSISTENT |
| `caddy_data` / `caddy_config` | TLS certificates and Caddy state | FILE SYSTEM PERSISTENT |
| Docker engine | Images and `publy-*` containers | FILE SYSTEM PERSISTENT (engine) |
| In-memory registries | Hydrated from PostgreSQL on boot | Recovered |

Ephemeral / regenerable: Docker build cache, analyzer/planner in-memory upload records after process restart (re-upload or keep the on-disk extract and re-run deploy in the same process).

### Start

```powershell
docker compose --env-file .env.production -f docker-compose.prod.yml up --build -d
```

Migrations run automatically when `publy-api` starts (`initializePersistence`). You can also run `pnpm --prefix backend migrate` against `DATABASE_URL`.

### Health checks

| Service | Process (liveness) | Traffic (readiness) |
| --- | --- | --- |
| API | `GET /health` — process up; no dependency scan | `GET /ready` — Postgres, writable storage, registries initialized. No Docker listing. |
| Web | `GET /health` — `{ status: "ok", service: "Publy Web" }` | none (Caddy treats web as up when this succeeds) |
| Postgres | `pg_isready` | data directory |
| Caddy | `caddy version` | proxies to healthy `web` |

Operator commands (repo root): `npm run preflight:production`, `status:production`, `cleanup:production`, `verify:backup`, `backup:production`, `test:real-beta`. Launch runbook: [beta-launch.md](beta-launch.md).

### Reverse proxy

Caddy is included in `docker-compose.prod.yml`. Do not publish `web` or `api` ports. CLI:

```powershell
$env:PUBLY_API_URL = "https://publy.example.com/api/publy"
$env:PUBLY_PUBLIC_URL = "https://publy.example.com"
```

### Runtime Docker requirements

- Host Docker engine (Docker Desktop or Linux `docker`)
- API may mount `/var/run/docker.sock` (root-equivalent for that engine — trusted operators only)
- Named network `publy-runtime` for user containers
- Postgres is **not** attached to `publy-runtime`
- User-app ports are published to `127.0.0.1` only when host ports are used

### Backup

- PostgreSQL: `pg_dump` the `publy` database (users, projects, deployment metadata, logs)
- Storage volume: `PUBLY_STORAGE_PATH` (`uploads/` + `generated/`)
- Docker: images/containers survive API restart via reconciliation; they do not survive a full engine wipe

### Restart behavior

After **API restart**: migrations (no-op if current) → hydrate registries from PostgreSQL → reserve RUNNING ports → confirm/adopt `publy-*` containers. Public `/p/<slug>` URLs stay stable.

After **web restart**: no deployment state. Reverse proxy + `/p/<slug>` continue.

After **PostgreSQL restart**: API `/ready` fails until it is back; `/health` still reports process liveness.

After **host restart**: start Docker, Compose (`postgres`, then `api`/`web` if used), then existing `publy-*` containers if they have restart policies. The API reconciles whatever is running.

## Security boundaries

Public:

- Caddy on ports 80 and 443 (dashboard, `/p/<slug>`)

Private:

- PostgreSQL
- Docker socket / daemon
- User application host ports
- `SESSION_SECRET`, database password, `publy.json` runtime env values

APIs omit `environment` from deployment/runtime JSON. `.env` files are excluded from uploaded projects.
