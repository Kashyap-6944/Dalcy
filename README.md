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
└── server/     # legacy demo server; not used by the deployment workflow
```

## Prerequisites

- Node.js 20 or newer
- npm
- pnpm
- Docker Desktop with the Linux container engine running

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

Keep the backend running for the entire session. Its deployment registry,
activities, and logs are currently stored in memory.

### Terminal 1: Docker Desktop

Start Docker Desktop and verify:

```powershell
docker version
```

### Terminal 2: Backend

```powershell
cd C:\path\to\Dalcy\backend
pnpm dev
```

The API starts at `http://localhost:4000`. Verify it in another terminal:

```powershell
curl.exe http://localhost:4000/health
curl.exe http://localhost:4000/deployments
```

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

```powershell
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

You can inspect the read APIs directly:

```powershell
curl.exe http://localhost:4000/deployments
curl.exe http://localhost:4000/deploy/<deploymentId>
curl.exe http://localhost:4000/api/v1/deploy/<deploymentId>/activity
curl.exe http://localhost:4000/api/v1/deploy/<deploymentId>/logs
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

- Backend port: set `PORT`; default is `4000`.
- CLI API URL: set `PUBLY_API_URL`; default is `http://localhost:4000`.
- Frontend proxy target: set `PUBLY_API_ORIGIN`; default is
  `http://localhost:4000`.
- Direct browser API base: optionally set
  `NEXT_PUBLIC_DEPLOYMENT_API_BASE_URL`.

Restart the relevant process after changing environment variables.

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

On startup the backend reconciles with Docker: existing `publy-*` containers
are adopted back into the registry (status, port, and — for containers created
after labels were introduced — application name), and their host ports are
re-reserved. Activity timelines and deployment logs are still process-local
and reset on restart.

### Dashboard cannot reach the API

Verify the backend is on port 4000 and start the frontend with:

```powershell
$env:PUBLY_API_ORIGIN = "http://localhost:4000"
npm run dev
```