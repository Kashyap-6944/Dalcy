# Publy Backend

Foundation for the Publy API — a platform that lets developers publish small software without managing infrastructure.

Current milestones: HTTP foundation + ZIP upload + extraction + project analyzer.
No Docker generation or deployment yet.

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
│   │   └── upload.route.ts         # POST /upload
│   ├── controllers/
│   │   └── upload.controller.ts    # Thin HTTP adapter for uploads
│   ├── services/
│   │   ├── upload.service.ts              # Upload orchestration + metadata
│   │   ├── extractor.service.ts           # ZIP extract + single-root flatten
│   │   ├── project-analyzer.service.ts    # Read-only framework/runtime inspect
│   │   └── runtime-planner.service.ts     # Deployment plan from analysis
│   ├── middleware/
│   │   └── upload.middleware.ts    # Multer ZIP ingest (250MB)
│   └── utils/                      # Shared helpers (future)
├── uploads/                        # uploads/{deploymentId}/project/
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
