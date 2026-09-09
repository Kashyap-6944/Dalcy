# Publy

**Publish Software, Not Infrastructure.**

Publy packages a local project through its CLI, sends it to the deployment
engine, builds and starts a Docker container, and displays its state, activity,
and structured logs in the dashboard.

## Repository layout

```text
Dalcy/
├── backend/    # Express deployment API and Docker orchestration
├── frontend/   # Next.js dashboard
├── publy-cli/  # publish and deployment management commands
├── docs/       # local + production operations
└── server/     # legacy demo server; not used by the deployment workflow
```

## Prerequisites

- Node.js 20 or newer
- npm
- pnpm
- Docker Desktop with the Linux container engine running
- PostgreSQL 16 (provided by `docker compose` in this repo)

Verify the tools before setup:

```powershell
node --version
npm --version
pnpm --version
docker version
```

`docker version` must show both a Client and Server section. Start Docker
Desktop and wait for the engine if the Server section reports a connection
error.

## One-time setup

Run these commands from PowerShell:

```powershell
cd C:\path\to\Dalcy\backend
pnpm install

cd ..\frontend
npm install

cd ..\publy-cli
pnpm install
pnpm build
pnpm link --global
```

Confirm the CLI is available:

```powershell
publy --version
```

If global linking is unavailable, use the direct CLI command shown below.

## Start Publy manually

Projects, deployments, activity, and stored logs persist in PostgreSQL.
Docker reconciliation restores runtime reality after a backend restart.

### Terminal 1: Docker Desktop + PostgreSQL

Start Docker Desktop and verify:

```powershell
docker version
```

Then start the local database from the repo root:

```powershell
cd C:\path\to\Dalcy
docker compose up -d postgres
```

Copy `backend/.env.example` to `backend/.env` if needed. The default is:

```
DATABASE_URL=postgresql://publy:publy@127.0.0.1:5432/publy
FRONTEND_ORIGIN=http://localhost:3000
SESSION_SECRET=dev-only-session-secret-change-me
```

Open `/signup` to create an account, then `/dashboard`. CLI publishing requires `publy login`.

The first administrator is assigned explicitly. Sign up as that person, then
either set `ADMIN_BOOTSTRAP_EMAIL` in `backend/.env` to that exact email and
restart the API, or run:

```powershell
pnpm --prefix backend grant-admin -- you@example.com
```

Both are safe to repeat. They never create accounts or promote anyone else.
Admin UI is at `/admin` and is hidden from normal users.

Authentication uses HTTP-only session cookies (browser) or
`publy login` / `PUBLY_SESSION_TOKEN` (CLI). Set `SESSION_SECRET` in
production. The Next.js `/api/publy` proxy forwards cookies to the API.

Run migrations once (also runs automatically when the API starts):

```powershell
pnpm --prefix backend migrate
```

### Terminal 2: Backend

```powershell
cd C:\path\to\Dalcy\backend
pnpm dev
```

The API starts at `http://localhost:4000`. Verify it in another terminal:

```powershell
curl.exe http://localhost:4000/health
```

`GET /deployments` and other account APIs require a session. Without a cookie
they return `401 UNAUTHENTICATED`.

Do not start the legacy `server/` project because it can also claim port 4000.

### Terminal 3: Frontend

```powershell
cd C:\path\to\Dalcy\frontend
$env:PUBLY_API_ORIGIN = "http://localhost:4000"
npm run dev
```

Open:

- Landing page: `http://localhost:3000`
- Deployment dashboard: `http://localhost:3000/dashboard`

Run only one frontend development server. If port 3000 is occupied, stop the
older process before restarting the frontend.

### Terminal 4: Publish an application

Change to the application you want to publish. The project must contain its
package-manager lockfile because generated Dockerfiles use reproducible install
commands such as `npm ci`.

For an npm application:

```powershell
cd C:\path\to\your\application
npm install

$env:PUBLY_API_URL = "http://localhost:4000"
publy login --email you@example.com --password your-password
publy publish
```

Without a globally linked CLI:

```powershell
$env:PUBLY_API_URL = "http://localhost:4000"
node C:\path\to\Dalcy\publy-cli\dist\index.js publish
```

The application should:

- use a supported framework such as Next.js, Vite, Express, NestJS, Fastify,
  FastAPI, or Flask;
- include a valid start command;
- listen on `0.0.0.0`, not only `localhost`;
- listen on the framework port or the `PORT` environment variable.

Publy allocates a host port from 3100 through 3999. The CLI prints the
deployment ID and URL after a successful publish.

## Use the dashboard

The deployment list refreshes every five seconds. Select a row to open:

- **Overview** — runtime, image, container, port, timestamps, status, and URL.
- **Activity** — lifecycle events refreshed every two seconds.
- **Logs** — structured upload, analyzer, planner, Docker, container, and
  application output refreshed every two seconds.

Dashboard actions support opening, stopping, restarting, and deleting a
deployment.

## CLI management

The CLI talks to the backend directly (not through the Next.js cookie proxy).
Sign in first. The session token is stored in `~/.publy/credentials.json`
or `PUBLY_SESSION_TOKEN`.

```powershell
publy signup
publy login
publy whoami
publy logout
publy deployments
publy status <deploymentId>
publy stop <deploymentId>
publy restart <deploymentId>
publy delete <deploymentId>
```

## Manual end-to-end verification

1. Confirm Docker Desktop is running.
2. Start the backend and verify `/health`.
3. Start the frontend and open `/dashboard`.
4. Run `publy publish` from a project with a lockfile.
5. Confirm the CLI reports `RUNNING` and a URL.
6. Confirm the deployment appears in the dashboard.
7. Open Overview, Activity, and Logs.
8. Open the deployed URL.
9. Stop the deployment and confirm `STOPPED`.
10. Restart it and confirm it returns to `RUNNING`.
11. Delete it and confirm the row disappears.

You can inspect the read APIs with a session cookie from `/auth/login`:

```powershell
curl.exe -c cookies.txt -b cookies.txt -H "Content-Type: application/json" `
  -d "{\"email\":\"you@example.com\",\"password\":\"your-password\"}" `
  http://localhost:4000/auth/login
curl.exe -b cookies.txt http://localhost:4000/deployments
curl.exe -b cookies.txt http://localhost:4000/deploy/<deploymentId>
curl.exe -b cookies.txt http://localhost:4000/api/v1/deploy/<deploymentId>/activity
curl.exe -b cookies.txt http://localhost:4000/api/v1/deploy/<deploymentId>/logs
```

## Automated smoke test (dogfooding)

Publy can deploy its own frontend. The smoke test publishes `frontend/`
through the CLI, waits for the container, verifies the health check and the
`/dashboard` route, then deletes the deployment:

```powershell
npm run smoke
```

Pass `--keep` to leave the deployment running:

```powershell
npm run smoke -- --keep
```

Docker must be running. The script reuses a backend already listening on
port 4000, or starts one for the duration of the test.

## Build and quality checks

```powershell
cd C:\path\to\Dalcy\backend
pnpm build
pnpm lint

cd ..\frontend
npm run lint
npm run build

cd ..\publy-cli
pnpm typecheck
pnpm build
```

## Configuration

See [docs/operations.md](docs/operations.md) for local vs production topology, volumes, health checks, and reverse-proxy expectations.

- `PUBLY_ENV` — `development` (default) or `production`.
- Backend port: `PORT` (default `4000`).
- Database: `DATABASE_URL` (required to start the API).
- Session secret: `SESSION_SECRET` (required in production).
- Public origin: `PUBLY_PUBLIC_URL` or `PUBLIC_APP_BASE_URL` (required in production; never localhost there). Canonical project URLs are `{origin}/p/<slug>`.
- Browser CORS: `FRONTEND_ORIGIN` (comma-separated; never `*`).
- Storage root: `PUBLY_STORAGE_PATH` (uploads + generated Dockerfiles). Defaults to the process working directory.
- Runtime network: `PUBLY_RUNTIME_NETWORK` (default `publy-runtime`).
- CLI: `PUBLY_API_URL` (API), `PUBLY_PUBLIC_URL` (share origin). Optional `PUBLY_SESSION_TOKEN`.
- Frontend proxy: `PUBLY_API_ORIGIN` (default `http://localhost:4000`).
- Frontend public origin: `NEXT_PUBLIC_SITE_URL`.

Restart the relevant process after changing environment variables.

Local Postgres is started with `docker compose up -d postgres` and is bound to `127.0.0.1:5432` only. Production: `docker compose --env-file .env.production -f docker-compose.prod.yml up --build -d` (Caddy publishes 80/443 only). See [docs/production.md](docs/production.md).

## Authentication

Browser sessions use an HTTP-only `publy_session` cookie. The Next.js
`/api/publy` proxy forwards `Cookie` and `Set-Cookie`, so the browser never
stores a token in `localStorage`.

CLI sessions use the same server-side session row, sent as
`Authorization: Bearer <token>`. Anonymous publish is rejected.

`/p/<slug>` and `/share/<slug>` stay public. Authentication protects the
dashboard and account APIs, not published applications.

New accounts start on the Free plan. Limits are enforced on the backend
before extract/build. Public plan catalog: `GET /plans`. Signed-in usage:
`GET /account/usage`. The product page is `/pricing`.

## Troubleshooting

### Docker engine connection failure

Start Docker Desktop and wait until Linux containers are ready:

```powershell
docker version
```

### Docker build fails at `npm ci`

Generate and commit the application lockfile:

```powershell
npm install
```

### Backend restarts and existing containers

PostgreSQL is the source of truth for users, projects, deployments, activity,
and stored logs. On startup the backend:

1. Loads domain history from PostgreSQL
2. Reserves host ports already used by RUNNING deployments
3. Reconciles live `publy-*` containers (confirm known, adopt unknown)

Activity and logs are retained (logs keep the newest 2,000 lines per
deployment). Uploaded trees live under `PUBLY_STORAGE_PATH` (`uploads/{id}/project`
by default) and survive process restart when that path is a mounted volume.
A deploy still needs the extracted tree on disk from the matching upload.

### Dashboard cannot reach the API

Verify the backend is on port 4000 and start the frontend with:

```powershell
$env:PUBLY_API_ORIGIN = "http://localhost:4000"
npm run dev
```