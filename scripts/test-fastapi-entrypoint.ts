/**
 * FastAPI ASGI entrypoint discovery regression lock.
 *
 * Run: npm run test:fastapi-entrypoint
 */
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  discoverFastapiAsgiEntrypoint,
  formatUvicornStartCommand,
} from "../backend/src/services/fastapi-entrypoint.service.ts";
import { projectAnalyzer } from "../backend/src/services/project-analyzer.service.ts";
import { runtimePlanner } from "../backend/src/services/runtime-planner.service.ts";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const uploadedInsight = path.join(
  repoRoot,
  "backend",
  "uploads",
  "e01420f6-58f3-457e-9cc1-2488737c8578",
  "project",
);

async function withTemp(run: (root: string) => Promise<void>) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "publy-fastapi-"));
  try {
    await run(root);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
}

async function write(root: string, relative: string, contents: string) {
  const absolute = path.join(root, ...relative.split("/"));
  await fs.mkdir(path.dirname(absolute), { recursive: true });
  await fs.writeFile(absolute, contents);
}

const FASTAPI_APP = `from fastapi import FastAPI

app = FastAPI()
`;

async function main() {
  // 1. Root main.py → main:app
  await withTemp(async (root) => {
    await write(root, "main.py", FASTAPI_APP);
    await write(root, "requirements.txt", "fastapi\nuvicorn\n");
    const discovery = await discoverFastapiAsgiEntrypoint(root);
    assert.equal(discovery.status, "found");
    if (discovery.status === "found") {
      assert.equal(discovery.entrypoint.module, "main");
      assert.equal(discovery.entrypoint.object, "app");
    }
    const analysis = await projectAnalyzer.analyze(root);
    assert.equal(analysis.framework, "fastapi");
    assert.equal(analysis.asgiEntrypoint, "main:app");
    assert.equal(
      analysis.startCommand,
      "uvicorn main:app --host 0.0.0.0 --port 8000",
    );
    const plan = runtimePlanner.plan(analysis);
    assert.ok(plan);
    assert.equal(plan.startCommand, analysis.startCommand);
  });

  // 2. src/main.py → src.main:app
  await withTemp(async (root) => {
    await write(root, "src/main.py", FASTAPI_APP);
    await write(root, "requirements.txt", "fastapi\n");
    const discovery = await discoverFastapiAsgiEntrypoint(root);
    assert.equal(discovery.status, "found");
    if (discovery.status === "found") {
      assert.equal(`${discovery.entrypoint.module}:${discovery.entrypoint.object}`, "src.main:app");
    }
  });

  // 3. app/main.py → app.main:app
  await withTemp(async (root) => {
    await write(root, "app/__init__.py", "");
    await write(root, "app/main.py", FASTAPI_APP);
    await write(root, "requirements.txt", "fastapi\n");
    const discovery = await discoverFastapiAsgiEntrypoint(root);
    assert.equal(discovery.status, "found");
    if (discovery.status === "found") {
      assert.equal(`${discovery.entrypoint.module}:${discovery.entrypoint.object}`, "app.main:app");
    }
    const analysis = await projectAnalyzer.analyze(root);
    assert.equal(analysis.asgiEntrypoint, "app.main:app");
    assert.match(analysis.startCommand, /^uvicorn app\.main:app /);
  });

  // 4. server.py → server:app
  await withTemp(async (root) => {
    await write(root, "server.py", FASTAPI_APP);
    const discovery = await discoverFastapiAsgiEntrypoint(root);
    assert.equal(discovery.status, "found");
    if (discovery.status === "found") {
      assert.equal(`${discovery.entrypoint.module}:${discovery.entrypoint.object}`, "server:app");
    }
  });

  // 5. application = FastAPI()
  await withTemp(async (root) => {
    await write(
      root,
      "main.py",
      `from fastapi import FastAPI\n\napplication = FastAPI()\n`,
    );
    const discovery = await discoverFastapiAsgiEntrypoint(root);
    assert.equal(discovery.status, "found");
    if (discovery.status === "found") {
      assert.equal(
        `${discovery.entrypoint.module}:${discovery.entrypoint.object}`,
        "main:application",
      );
    }
  });

  // 6. api = FastAPI()
  await withTemp(async (root) => {
    await write(
      root,
      "main.py",
      `from fastapi import FastAPI\n\napi = FastAPI()\n`,
    );
    const discovery = await discoverFastapiAsgiEntrypoint(root);
    assert.equal(discovery.status, "found");
    if (discovery.status === "found") {
      assert.equal(`${discovery.entrypoint.module}:${discovery.entrypoint.object}`, "main:api");
    }
  });

  // 7. Multiple candidates → ambiguous diagnostic
  await withTemp(async (root) => {
    await write(root, "src/main.py", FASTAPI_APP);
    await write(root, "backend/main.py", FASTAPI_APP);
    const discovery = await discoverFastapiAsgiEntrypoint(root);
    assert.equal(discovery.status, "ambiguous");
    if (discovery.status === "ambiguous") {
      assert.match(discovery.message, /Multiple FastAPI entrypoints/i);
      assert.match(discovery.message, /src\.main:app/);
      assert.match(discovery.message, /backend\.main:app/);
    }
    await write(root, "requirements.txt", "fastapi\n");
    const analysis = await projectAnalyzer.analyze(root);
    assert.equal(analysis.framework, "fastapi");
    assert.equal(analysis.startCommand, "");
    assert.ok(analysis.asgiDiscoveryError);
    assert.equal(runtimePlanner.plan(analysis), null);
  });

  // 8. FastAPI deps but no ASGI app → clear failure
  await withTemp(async (root) => {
    await write(root, "requirements.txt", "fastapi\nuvicorn\n");
    await write(root, "utils.py", "def helper():\n    return 1\n");
    const discovery = await discoverFastapiAsgiEntrypoint(root);
    assert.equal(discovery.status, "none");
    const analysis = await projectAnalyzer.analyze(root);
    assert.equal(analysis.framework, "fastapi");
    assert.equal(analysis.startCommand, "");
    const plan = runtimePlanner.plan(analysis);
    assert.equal(plan, null);
    assert.match(
      runtimePlanner.describeFailure(analysis),
      /could not identify an ASGI application/i,
    );
  });

  // 9. Root main.py remains preferred over nested when both exist
  await withTemp(async (root) => {
    await write(root, "main.py", FASTAPI_APP);
    await write(root, "src/main.py", FASTAPI_APP);
    const discovery = await discoverFastapiAsgiEntrypoint(root);
    assert.equal(discovery.status, "found");
    if (discovery.status === "found") {
      assert.equal(`${discovery.entrypoint.module}:${discovery.entrypoint.object}`, "main:app");
    }
  });

  // 10. publy.json asgi override
  await withTemp(async (root) => {
    await write(root, "src/main.py", FASTAPI_APP);
    await write(root, "backend/main.py", FASTAPI_APP);
    await write(
      root,
      "publy.json",
      JSON.stringify({ asgi: "backend.main:app" }, null, 2),
    );
    const discovery = await discoverFastapiAsgiEntrypoint(root);
    assert.equal(discovery.status, "found");
    if (discovery.status === "found") {
      assert.equal(
        `${discovery.entrypoint.module}:${discovery.entrypoint.object}`,
        "backend.main:app",
      );
    }
  });

  // Live failing InsightAPI upload
  try {
    await fs.access(uploadedInsight);
    const live = await projectAnalyzer.analyze(uploadedInsight);
    assert.equal(live.framework, "fastapi");
    assert.equal(live.asgiEntrypoint, "app.main:app");
    assert.equal(
      live.startCommand,
      "uvicorn app.main:app --host 0.0.0.0 --port 8000",
    );
    const plan = runtimePlanner.plan(live);
    assert.ok(plan);
    assert.equal(plan.startCommand, live.startCommand);
    assert.equal(plan.healthCheck, "/health");
    assert.equal(
      formatUvicornStartCommand(
        { module: "app.main", object: "app", relativePath: "app/main.py" },
        8000,
      ),
      "uvicorn app.main:app --host 0.0.0.0 --port 8000",
    );
    console.log("live upload e01420f6: app.main:app OK");
  } catch (error) {
    if (
      error &&
      typeof error === "object" &&
      "code" in error &&
      error.code === "ENOENT"
    ) {
      console.log("live upload e01420f6: skipped (not on disk)");
    } else {
      throw error;
    }
  }

  console.log("fastapi-entrypoint regression lock: PASS");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
