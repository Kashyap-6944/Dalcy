# External beta launch (operator)

Single-host Publy: users upload a ZIP, Publy builds it, they get one `https://<domain>/p/<slug>` link.

This is a **trusted external beta** on one Linux server. It is not a multi-tenant sandbox, not Kubernetes, and not a billing product.

## Before launch

### Server

- Ubuntu 22.04/24.04 (or similar) with a public IPv4
- ~4 GB RAM and ~20 GB free disk to start (images grow)
- Docker Engine + Compose v2
- User in the `docker` group

### DNS

```text
A record:  publy.example.com  →  this server
```

Wait until the hostname resolves from the public internet before the first Caddy start (Let's Encrypt HTTP-01).

### Firewall

Open **80** and **443** only. Do not expose PostgreSQL, Docker, or ports `3100–3999`.

```bash
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw enable
```

### Environment

```bash
cp .env.production.example .env.production
# fill SESSION_SECRET, POSTGRES_PASSWORD, PUBLY_PUBLIC_URL, PUBLY_DOMAIN, CADDY_EMAIL
```

| Variable | Rule |
| --- | --- |
| `PUBLY_ENV` | `production` |
| `PUBLY_PUBLIC_URL` | `https://<domain>` — no path, no localhost |
| `PUBLY_DOMAIN` | hostname only; must match the URL host |
| `SESSION_SECRET` | ≥ 32 random characters |
| `CADDY_EMAIL` | Let's Encrypt account |
| `POSTGRES_PASSWORD` | strong random value |
| `PUBLY_MAX_CONCURRENT_BUILDS` | default `1` (in-process queue, this host only) |
| `PUBLY_BUILD_TIMEOUT_SECONDS` | default `600` |
| `PUBLY_RUNTIME_MEMORY_LIMIT` | default `512m` |
| `PUBLY_RUNTIME_CPU_LIMIT` | default `0.5` |

Generate secrets: `openssl rand -hex 32`.

### Backup destination

Pick a directory **off this host** when you can. On the host, `/var/backups/publy` is acceptable for the first week if you copy files elsewhere.

```bash
sudo mkdir -p /var/backups/publy
```

### Admin bootstrap

Set `ADMIN_BOOTSTRAP_EMAIL` to an existing account email (or sign up first, then set it and restart `api`). That user becomes `ADMIN` on API boot.

## Launch

```bash
cd /path/to/Dalcy
npm run preflight:production
docker compose --env-file .env.production -f docker-compose.prod.yml up --build -d
npm run status:production
```

If `publy-runtime` already exists on this Docker engine, add `-f deploy/compose.runtime-external.yml`.

First boot: Caddy requests certificates; the API migrates PostgreSQL; the web image bakes `NEXT_PUBLIC_SITE_URL`. Changing the domain requires rebuilding `web`.

## Verify

```bash
npm run preflight:production
npm run status:production
npm run verify:backup
```

Against the live origin:

```bash
export PUBLY_TEST_BASE_URL=https://publy.example.com
export PUBLY_TEST_EMAIL=you@example.com
export PUBLY_TEST_PASSWORD='…'
export PUBLY_TEST_ADMIN_EMAIL=admin@example.com   # optional
export PUBLY_TEST_ADMIN_PASSWORD='…'              # optional
npm run test:real-beta
```

On the production host you can also restart API/web during that test:

```bash
PUBLY_TEST_RESTART=1 npm run test:real-beta
```

Internal TLS lab (not Let's Encrypt): `CADDYFILE=Caddyfile.internal` and `npm run test:external-beta`.

## After launch

### Logs

```bash
docker compose --env-file .env.production -f docker-compose.prod.yml logs -f api
docker compose --env-file .env.production -f docker-compose.prod.yml logs -f web
docker compose --env-file .env.production -f docker-compose.prod.yml logs -f caddy
```

User app logs: dashboard → deployment → logs (or `GET /deploy/:id/logs` while authenticated).

### Restart Publy

```bash
docker compose --env-file .env.production -f docker-compose.prod.yml restart api
docker compose --env-file .env.production -f docker-compose.prod.yml restart web
docker compose --env-file .env.production -f docker-compose.prod.yml restart caddy
```

API restart reloads registries from PostgreSQL and reconciles `publy-*` containers. Share URLs stay the same.

### Restart a user app

Admin dashboard → deployment → Restart, or the owner uses the dashboard / `publy restart <id>`.

### Admin dashboard

Open `https://<domain>/admin` as the bootstrap admin. Approve plan upgrades under Upgrade requests. Audit log is on the same site.

### Backups

```bash
PUBLY_BACKUP_DIR=/var/backups/publy npm run verify:backup
PUBLY_BACKUP_DIR=/var/backups/publy npm run backup:production
```

`verify:backup` does **not** claim a dump exists unless you set `PUBLY_BACKUP_FILE` to a real file. Restore steps: [production.md](production.md).

### Cleanup temporary Docker leftovers

```bash
npm run cleanup:production            # report only
npm run cleanup:production -- --apply
```

Removes dead/created `publy-<uuid>` containers and unused `publy-<uuid>` images. Does **not** prune the engine, stop running apps, or delete STOPPED apps (restart needs those containers). Persistent history stays in PostgreSQL.

## Emergency

| Problem | What to do |
| --- | --- |
| API down (`/api/publy/ready` 503) | `docker compose … logs api`; Postgres health; `restart api`. `/health` can still be 200 while `/ready` is 503. |
| Web down (`/health` fails) | `restart web`. Public `/p/<slug>` also fails because Caddy fronts `web`. |
| Postgres down | `restart postgres`, wait for healthy, then `restart api`. Do not delete `publy_postgres`. |
| Caddy certificate fails | DNS A record, ports 80/443 on the public NIC, `CADDY_EMAIL`, `PUBLY_DOMAIN` matches DNS. `docker compose … logs caddy`. |
| One user app burns CPU/RAM | Stop it in admin. Limits are `PUBLY_RUNTIME_MEMORY_LIMIT` / `PUBLY_RUNTIME_CPU_LIMIT` on **new** runs; restart the app to apply new limits. |
| Docker disk fills | `docker system df`. `npm run cleanup:production -- --apply`. Do **not** `docker system prune -a`. Failed uploads leave trees under the storage volume until the deployment is deleted. |

## Health endpoints

| URL | Guarantee |
| --- | --- |
| `GET /health` (web) | Next.js process is alive |
| `GET /api/publy/health` | API process is alive (no Postgres/Docker scan) |
| `GET /api/publy/ready` | Postgres `SELECT 1`, upload/generated dirs writable, registries hydrated. **No Docker listing.** |

Compose traffic probes should use `/ready` for the API and `/health` for web.

## Build queue (beta)

`PUBLY_MAX_CONCURRENT_BUILDS` is an **in-memory semaphore in the API process**. It is not shared across multiple API replicas. Default is 1. Extra publishes wait with “Queued — waiting for available build capacity.”

## Cleanup policy

| Keep | Remove when safe |
| --- | --- |
| PostgreSQL users, projects, deployments, activity, logs | Temporary extract/build workspace after **user delete** |
| Caddy certs (`caddy_data`) | Failed-build images (`publy-<uuid>`) after fail or delete |
| STOPPED app containers | Dead/created leftover containers (operator cleanup) |
