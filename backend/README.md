# Publy Backend

Foundation for the Publy API — a platform that lets developers publish small software without managing infrastructure.

This milestone ships a clean Express + TypeScript skeleton only. No deployment, auth, database, or business logic yet.

## Folder Structure

```
backend/
├── src/
│   ├── app.ts                 # Express app factory (no listen)
│   ├── server.ts              # Process entrypoint (binds PORT)
│   ├── config/
│   │   └── env.ts             # Typed environment loading
│   ├── routes/
│   │   └── health.route.ts    # GET /health
│   ├── controllers/           # HTTP adapters (future)
│   ├── services/              # Domain services (future)
│   ├── middleware/            # Cross-cutting middleware (future)
│   └── utils/                 # Shared helpers (future)
├── package.json
├── tsconfig.json
├── eslint.config.mjs
├── .prettierrc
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

Health check:

```bash
curl http://localhost:4000/health
```

Expected response:

```json
{
  "status": "ok",
  "service": "Publy API",
  "version": "0.1.0"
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
