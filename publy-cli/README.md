# Publy CLI

Standalone command-line client for publishing and managing projects through the
Publy REST API.

## Development

```bash
pnpm install
pnpm build
pnpm link --global
```

The `publy` command then becomes available globally:

```bash
publy login --email you@example.com --password secret
publy whoami
publy publish
publy publish --name invoice-api
publy deployments
publy logout
publy status <deploymentId>
publy stop <deploymentId>
publy restart <deploymentId>
publy delete <deploymentId>
```

The API defaults to `http://localhost:4000`. On a production host, use the
HTTPS origin through Caddy and the Next.js proxy:

```bash
PUBLY_API_URL=https://publy.example.com/api/publy
PUBLY_PUBLIC_URL=https://publy.example.com
publy deployments
```

Locally:

```bash
PUBLY_API_URL=https://api.example.com publy deployments
```

On PowerShell:

```powershell
$env:PUBLY_API_URL = "http://localhost:4000"
publy deployments
```

## Application names

Every deployment gets a readable application name, resolved in this order:

1. `publy publish --name <name>`
2. `"name"` in `publy.json` at the project root
3. The project folder name (sanitized)
4. A generated fallback

Example `publy.json` (unknown properties are ignored):

```json
{
  "name": "invoice-api"
}
```

Names must be 3-50 characters of lowercase letters, numbers, and hyphens.

## Environment variables

`publy.json` can define runtime environment variables that Publy injects into
the container (`docker run -e`):

```json
{
  "name": "invoice-api",
  "env": {
    "API_ORIGIN": "http://host.docker.internal:4000",
    "FEATURE_FLAG": "on"
  }
}
```

Rules: keys must look like `MY_VAR`, values must be strings (max 1024 chars),
at most 32 variables. `PORT` is reserved — Publy manages it. Invalid entries
are skipped with a warning in the deployment logs; they never fail a deploy.

## Publish exclusions

Project archives exclude:

- `node_modules/`
- `.git/`
- `dist/`
- `build/`
- `coverage/`
- `.next/`, `.turbo/`, `.vercel/`, `out/`
- local `.env` files

Archives are streamed to a temporary directory and removed after upload.
