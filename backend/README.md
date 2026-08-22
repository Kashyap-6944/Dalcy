# Publy Backend

Foundation for the Publy API — a platform that lets developers publish small software without managing infrastructure.

Current milestones: upload → extract → analyze → plan → Dockerfile → build → run
via DeploymentOrchestratorService.

## Folder Structure

```
backend/
├── src/
│   ├── app.ts                      # Express app factory (no listen)
│   ├── server.ts                   # Process entrypoint (binds PORT)
│   ├── config/
│   │   └── env.ts                  # Typed environment loading
│   ├── routes/
│   │   ├── health.route.ts         # GET /health
│   │   ├── upload.route.ts         # POST /upload
│   │   └── deploy.route.ts         # POST /deploy/:id , /deploy/:id/run
│   ├── controllers/
│   │   ├── upload.controller.ts    # Thin HTTP adapter for uploads
│   │   └── deploy.controller.ts    # Thin HTTP adapter for deploy pipeline
│   ├── services/
│   │   ├── upload.service.ts              # Upload orchestration + metadata
│   │   ├── extractor.service.ts           # ZIP extract + single-root flatten
│   │   ├── project-analyzer.service.ts    # Read-only framework/runtime inspect
│   │   ├── runtime-planner.service.ts     # Deployment plan from analysis
│   │   ├── dockerfile-generator.service.ts # Handlebars Dockerfile render
│   │   ├── docker-builder.service.ts      # Docker CLI image build (spawn)
│   │   ├── docker-client.service.ts       # Central Docker CLI abstraction
│   │   ├── port-allocator.service.ts      # Host ports 3100–3999
│   │   ├── container-runner.service.ts    # Docker CLI container run
│   │   ├── deployment-orchestrator.service.ts # Deploy pipeline coordinator
│   │   ├── deployment-registry.service.ts # In-memory lifecycle metadata
│   │   └── deployment-management.service.ts # Stop/restart/delete actions
│   ├── middleware/
│   │   └── upload.middleware.ts    # Multer ZIP ingest (250MB)
│   └── utils/                      # Shared helpers (future)
├── templates/
│   └── docker/
│       ├── node.hbs                # Node.js Dockerfile template
│       └── python.hbs              # Python Dockerfile template
├── uploads/                        # uploads/{deploymentId}/project/
├── generated/                      # generated/{deploymentId}/Dockerfile
├── package.json
├── tsconfig.json
├── .env.example
└── README.md
```

## How to Run

Prerequisites: Node.js 20+ and [pnpm](https://pnpm.io).

```bash
cd backend
pnpm install
cp .env.example .env
pnpm dev
```

API listens on `http://localhost:4000` by default.

### Health

```bash
curl http://localhost:4000/health
```

### Upload a ZIP

```bash
curl -X POST http://localhost:4000/upload \
  -F "project=@./my-app.zip"
```

Expected `201` response:

```json
{
  "success": true,
  "deploymentId": "5c6f2d1f-xxxx-xxxx-xxxx-xxxxxxxxxxxx",
  "message": "Project uploaded and extracted successfully.",
  "analysis": {
    "framework": "nextjs",
    "language": "typescript",
    "runtime": "node",
    "packageManager": "pnpm",
    "buildCommand": "pnpm build",
    "startCommand": "pnpm start",
    "port": 3000,
    "confidence": "high"
  },
  "plan": {
    "runtime": "node",
    "baseImage": "node:22-alpine",
    "workingDirectory": "/app",
    "installCommand": "pnpm install --frozen-lockfile",
    "buildCommand": "pnpm build",
    "startCommand": "pnpm start",
    "exposedPort": 3000,
    "outputDirectory": ".next",
    "healthCheck": "/",
    "environment": {
      "PORT": "3000",
      "NODE_ENV": "production"
    },
    "confidence": "high"
  }
}
```

### Deploy

After a successful upload (same API process, in-memory deployment registry):

```bash
curl -X POST http://localhost:4000/deploy/{deploymentId}
```

Runs analyze → plan → Dockerfile → image build → container run via the orchestrator.
Requires Docker CLI on the host.

### Deploy through the runtime endpoint

```bash
curl -X POST http://localhost:4000/deploy/{deploymentId}/run
```

This route also delegates to `DeploymentOrchestratorService`, which runs the
complete pipeline and allocates a free host port in the 3100–3999 range.

### Manage deployments

```bash
curl http://localhost:4000/deployments
curl http://localhost:4000/deploy/{deploymentId}
curl -X POST http://localhost:4000/deploy/{deploymentId}/stop
curl -X POST http://localhost:4000/deploy/{deploymentId}/restart
curl -X DELETE http://localhost:4000/deploy/{deploymentId}
```

The registry is in memory for this milestone, so records reset when the API
process restarts.

## Available Scripts

| Script       | Description                                      |
| ------------ | ------------------------------------------------ |
| `pnpm dev`   | Start the API with hot reload (`tsx watch`)      |
| `pnpm build` | Compile TypeScript to `dist/`                    |
| `pnpm start` | Run the compiled server (`node dist/server.js`)  |
| `pnpm lint`  | Run ESLint                                       |
| `pnpm format`| Format sources with Prettier                     |

## Design Notes

- `createApp()` is importable without starting a listener — keeps tests and future workers clean.
- Config is centralized in `config/env.ts`; do not read `process.env` elsewhere.
- Routes stay thin. Controllers and services will absorb HTTP and domain concerns as features land.
