# Production / external beta

Publy on a **single Linux server**: one HTTPS origin, one share URL per app.

This is a **controlled external beta**, not a multi-host production platform.

Launch checklist and emergency steps: [beta-launch.md](beta-launch.md).

```text
Internet
   ↓
Caddy (:80 + :443, TLS)
   ↓
publy-web
   ├── /api/publy/*  → publy-api
   └── /p/<slug>     → publy-api /proxy/<slug> → user containers
          ↓
       PostgreSQL (internal)
       Docker engine (socket, not public)
```

Local development is unchanged. See [operations.md](operations.md) for localhost.

## 1. Server prerequisites

- A public IPv4 (and optionally IPv6) address
- A DNS hostname you control
- Ubuntu 22.04/24.04 or similar
- Ports **80** and **443** free and reachable from the internet
- At least ~4 GB RAM and ~20 GB disk for a small beta (Docker images add up)
- Root or a user in the `docker` group

Do not expose PostgreSQL, Docker, or ports `3100–3999`.

## 2. Docker installation

On Ubuntu:

```bash
curl -fsSL https://get.docker.com | sh
sudo usermod -aG docker "$USER"
# log out and back in
docker version
docker compose version
```

The host Docker engine is required. Publy builds and runs **user application containers** on this machine.

## 3. Domain DNS setup

Create an **A record** (and **AAAA** if you have IPv6):

```text
publy.example.com  →  <server public IP>
```

No `www` is required. If you add `www`, it is a different hostname — this beta uses one origin.

Wait until DNS resolves from the public internet before the first Caddy start (Let's Encrypt HTTP-01).

```bash
dig +short publy.example.com
```

## 4. Environment configuration

From the cloned repo:

```bash
cp .env.production.example .env.production
nano .env.production
```

Required:

| Variable | Example | Rules |
| --- | --- | --- |
| `PUBLY_ENV` | `production` | |
| `PUBLY_PUBLIC_URL` | `https://publy.example.com` | `https://` origin only, not localhost, no path |
| `PUBLY_DOMAIN` | `publy.example.com` | Hostname only; must match the URL host |
| `CADDY_EMAIL` | `ops@example.com` | Let's Encrypt account email |
| `SESSION_SECRET` | `openssl rand -hex 32` | ≥ 32 characters, not an example placeholder |
| `POSTGRES_PASSWORD` | strong random value | |
| `FRONTEND_ORIGIN` | same as `PUBLY_PUBLIC_URL` | |

Compose sets `DATABASE_URL` and `PUBLY_STORAGE_PATH=/var/lib/publy` for the API container.

Generate secrets:

```bash
openssl rand -hex 32   # SESSION_SECRET
openssl rand -hex 16   # POSTGRES_PASSWORD
```

If you change `POSTGRES_PASSWORD` after the first boot, PostgreSQL will keep the original password in `publy_postgres`. Reset with `docker compose ... down -v` (destroys database data) or `ALTER USER`.

Lab without public DNS (self-signed TLS):

```bash
# in .env.production
CADDYFILE=Caddyfile.internal
PUBLY_PUBLIC_URL=https://publy.test
PUBLY_DOMAIN=publy.test
```

Browsers will warn; `curl -k` is expected.

## 5. Starting Publy

```bash
cd /path/to/Dalcy
docker compose --env-file .env.production -f docker-compose.prod.yml up --build -d
docker compose --env-file .env.production -f docker-compose.prod.yml ps
```

First boot: Caddy obtains certificates; the API runs migrations; the web image **bakes** `NEXT_PUBLIC_SITE_URL` at build time. Changing the public domain requires rebuilding `web`.

On a clean server Compose creates `publy-runtime`. If that network already exists (a local API on the same Docker engine), attach with `-f deploy/compose.runtime-external.yml`.

Health:

```bash
curl -fsS https://publy.example.com/health
curl -fsS https://publy.example.com/api/publy/ready
```

Dress rehearsal (internal TLS, from a machine with Docker):

```bash
npm run test:external-beta
```

CLI (through the same HTTPS origin, not a raw API port):

```bash
export PUBLY_API_URL=https://publy.example.com/api/publy
export PUBLY_PUBLIC_URL=https://publy.example.com
publy login --email you@example.com --password '…'
publy publish --name my-app
```

## 6. Viewing logs

```bash
docker compose --env-file .env.production -f docker-compose.prod.yml logs -f caddy
docker compose --env-file .env.production -f docker-compose.prod.yml logs -f web
docker compose --env-file .env.production -f docker-compose.prod.yml logs -f api
docker compose --env-file .env.production -f docker-compose.prod.yml logs -f postgres
```

User-app logs stay in the dashboard / `GET /deploy/:id/logs` (authenticated).

## 7. Restarting services

```bash
docker compose --env-file .env.production -f docker-compose.prod.yml restart api
docker compose --env-file .env.production -f docker-compose.prod.yml restart web
docker compose --env-file .env.production -f docker-compose.prod.yml restart caddy
docker compose --env-file .env.production -f docker-compose.prod.yml restart postgres
```

After **API** restart: registries reload from PostgreSQL, RUNNING ports are reserved, `publy-*` containers are reconciled. `/p/<slug>` stays the same.

Caddy restart does not change deployment records.

## 8. Updating Publy

```bash
git pull
docker compose --env-file .env.production -f docker-compose.prod.yml up --build -d
```

Rebuild is required when `PUBLY_PUBLIC_URL` changes (frontend bake) or when backend/frontend/Caddy config changes.

## 9. PostgreSQL backup

```bash
mkdir -p /var/backups/publy
docker compose --env-file .env.production -f docker-compose.prod.yml exec -T postgres \
  pg_dump -U publy -d publy --no-owner --format=custom \
  > /var/backups/publy/publy-$(date -u +%Y%m%dT%H%M%SZ).dump
```

This is users, projects, deployments, sessions, logs, and plans.

## 10. Publy storage backup

Uploaded trees and generated Dockerfiles live in the `publy_storage` volume (`/var/lib/publy` in the API container).

```bash
docker run --rm \
  -v publy_publy_storage:/from:ro \
  -v /var/backups/publy:/to \
  alpine tar czf /to/storage-$(date -u +%Y%m%dT%H%M%SZ).tgz -C /from .
```

The Compose volume name may be `publy_publy_storage` (project + volume). Confirm with `docker volume ls`.

Also back up Caddy certificates if you want to avoid re-issuing:

```bash
docker run --rm \
  -v publy_caddy_data:/from:ro \
  -v /var/backups/publy:/to \
  alpine tar czf /to/caddy-data-$(date -u +%Y%m%dT%H%M%SZ).tgz -C /from .
```

## 11. Restore procedure

1. Stop the stack: `docker compose --env-file .env.production -f docker-compose.prod.yml stop api web caddy`
2. Restore Postgres:

   ```bash
   docker compose --env-file .env.production -f docker-compose.prod.yml exec -T postgres \
     pg_restore -U publy -d publy --clean --if-exists < /var/backups/publy/publy-….dump
   ```

3. Restore storage into `publy_publy_storage` with `tar xzf` into a throwaway alpine container mounted on that volume.
4. Start the stack. The API reconciles containers; apps that were RUNNING come back if their containers still exist on the host engine.

Docker images/containers are **not** inside the Postgres dump. After a full host wipe, republish apps.

## 12. Failure troubleshooting

| Symptom | Check |
| --- | --- |
| Caddy / ACME fails | DNS A record, ports 80/443 on the public NIC, `CADDY_EMAIL`, `PUBLY_DOMAIN` matches DNS |
| `https://host` times out | Security group / firewall / `ufw allow 80,443/tcp` |
| Dashboard 502 | `docker compose ps` — `web` and `api` healthy; `PUBLY_API_ORIGIN` inside web is `http://api:4000` |
| `/ready` 503 | Postgres not healthy; `DATABASE_URL` password vs `POSTGRES_PASSWORD` |
| Signup cookie missing | `SESSION_SECRET` ≥ 32 chars; `AUTH_COOKIE_SECURE=1` requires HTTPS |
| `/p/<slug>` 503 | App not RUNNING; API logs; `docker ps --filter name=publy-` |
| Nested SPA 404 | Confirm you opened `/p/<slug>/…` on the **Publy** origin, not a host port |
| WebSocket fails | Caddy must stay on the path; do not strip Upgrade headers (this Caddyfile does not) |
| Publish can't talk to Docker | Socket mount `/var/run/docker.sock`; API container logs |
| User ports in a share link | Bug — share URLs are only `https://<domain>/p/<slug>` |
| Localhost in production boot | `PUBLY_PUBLIC_URL` must be `https://<domain>` |

Untrusted user code runs as Docker containers on this host. That is acceptable for a **trusted external beta**, not a hard multi-tenant sandbox.

Publy is ready for a **controlled external beta on a single production host**. It is not a multi-tenant, fully sandboxed production platform.

## Public vs private

Public: Caddy 80/443 only. Path `/` (Publy) and `/p/<slug>` (apps).

Private: `publy-web`, `publy-api`, PostgreSQL, Docker daemon, user-app published ports (`127.0.0.1:3100+`).
