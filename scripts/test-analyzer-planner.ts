/**
 * Analyzer + planner capability regression lock.
 *
 * Covers recognized frameworks, generic Node/npm plans, and unsupported cases.
 * Run: npm run test:analyzer-planner
 */
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { projectAnalyzer } from "../backend/src/services/project-analyzer.service.ts";
import {
  describePlanFailure,
  runtimePlanner,
} from "../backend/src/services/runtime-planner.service.ts";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const uploadedDropbox = path.join(
  repoRoot,
  "backend",
  "uploads",
  "cde5eb0d-ccdc-447f-80c5-273d392c51d7",
  "project",
);

async function withTemp(run: (root: string) => Promise<void>) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "publy-analyze-"));
  try {
    await run(root);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
}

async function writeJson(filePath: string, value: unknown) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, `${JSON.stringify(value, null, 2)}\n`);
}

async function main() {
  // 1. Known React/Vite
  await withTemp(async (root) => {
    await writeJson(path.join(root, "package.json"), {
      name: "vite-app",
      scripts: { build: "vite build", preview: "vite preview" },
      dependencies: { react: "^19.0.0", "react-dom": "^19.0.0" },
      devDependencies: { vite: "^8.0.0" },
    });
    await writeJson(path.join(root, "package-lock.json"), {
      name: "vite-app",
      lockfileVersion: 3,
    });
    const analysis = await projectAnalyzer.analyze(root);
    assert.equal(analysis.framework, "react-vite");
    const plan = runtimePlanner.plan(analysis);
    assert.ok(plan);
    assert.match(plan.startCommand, /preview/);
    assert.equal(plan.exposedPort, 5173);
  });

  // 2. Known Next.js
  await withTemp(async (root) => {
    await writeJson(path.join(root, "package.json"), {
      name: "next-app",
      scripts: { build: "next build", start: "next start" },
      dependencies: { next: "^15.0.0", react: "^19.0.0", "react-dom": "^19.0.0" },
    });
    const analysis = await projectAnalyzer.analyze(root);
    assert.equal(analysis.framework, "nextjs");
    const plan = runtimePlanner.plan(analysis);
    assert.ok(plan);
    assert.equal(plan.startCommand, "npm run start");
    assert.equal(plan.outputDirectory, ".next");
  });

  // 3. Generic Node/npm with start script (unknown framework)
  await withTemp(async (root) => {
    await writeJson(path.join(root, "package.json"), {
      name: "generic-api",
      scripts: {
        build: "echo build",
        start: "node server.js",
      },
    });
    await fs.writeFile(path.join(root, "server.js"), "console.log('ok')\n");
    const analysis = await projectAnalyzer.analyze(root);
    assert.equal(analysis.framework, "unknown");
    assert.equal(analysis.language, "javascript");
    assert.equal(analysis.packageManager, "npm");
    assert.equal(analysis.buildCommand, "npm run build");
    assert.equal(analysis.startCommand, "npm run start");
    const plan = runtimePlanner.plan(analysis);
    assert.ok(plan, "generic start script must produce a Node plan");
    assert.equal(plan.runtime, "node");
    assert.equal(plan.baseImage, "node:22-alpine");
    assert.equal(plan.startCommand, "npm run start");
    assert.equal(plan.buildCommand, "npm run build");
    assert.equal(plan.environment.PORT, "3000");
    assert.equal(plan.installCommand, "npm install");
  });

  // 4. Generic Node/npm with main entry only
  await withTemp(async (root) => {
    await writeJson(path.join(root, "package.json"), {
      name: "main-entry",
      main: "index.js",
    });
    await fs.writeFile(path.join(root, "index.js"), "console.log('hi')\n");
    const analysis = await projectAnalyzer.analyze(root);
    assert.equal(analysis.framework, "unknown");
    assert.equal(analysis.startCommand, "node index.js");
    const plan = runtimePlanner.plan(analysis);
    assert.ok(plan);
    assert.equal(plan.startCommand, "node index.js");
  });

  // 5. Generic frontend/static via preview script
  await withTemp(async (root) => {
    await writeJson(path.join(root, "package.json"), {
      name: "static-preview",
      scripts: {
        build: "vite build",
        preview: "vite preview",
      },
      // No vite in deps on purpose — still unknown, but preview is runnable.
    });
    const analysis = await projectAnalyzer.analyze(root);
    assert.equal(analysis.framework, "unknown");
    assert.equal(analysis.buildCommand, "npm run build");
    assert.match(analysis.startCommand, /preview/);
    const plan = runtimePlanner.plan(analysis);
    assert.ok(plan);
    assert.match(plan.startCommand, /preview/);
    assert.equal(plan.outputDirectory, "dist");
  });

  // 6. npm project with no runnable configuration → clear unsupported
  await withTemp(async (root) => {
    await writeJson(path.join(root, "package.json"), {
      name: "library-only",
      scripts: { test: "echo test" },
    });
    const analysis = await projectAnalyzer.analyze(root);
    assert.equal(analysis.framework, "unknown");
    assert.equal(analysis.startCommand, "");
    const plan = runtimePlanner.plan(analysis);
    assert.equal(plan, null);
    const message = describePlanFailure(analysis);
    assert.match(message, /couldn't determine how to run/i);
    assert.match(message, /scripts\.start/i);
    assert.match(message, /Language: javascript/i);
  });

  // 7. Empty folder / no manifest → unsupported (existing behavior, better UX)
  await withTemp(async (root) => {
    await fs.writeFile(path.join(root, "README.md"), "# nothing\n");
    const analysis = await projectAnalyzer.analyze(root);
    assert.equal(analysis.framework, "unknown");
    assert.equal(analysis.runtime, "unknown");
    const plan = runtimePlanner.plan(analysis);
    assert.equal(plan, null);
    assert.match(describePlanFailure(analysis), /couldn't determine how to run/i);
  });

  // 8. DropBox Lite monorepo (client+server) → express-vite optimized plan
  await withTemp(async (root) => {
    await writeJson(path.join(root, "package.json"), {
      name: "dropbox-lite",
      scripts: {
        "install:all":
          "npm install --prefix server && npm install --prefix client",
        build: "npm run build --prefix client && npm run build --prefix server",
        start: "npm run start --prefix server",
      },
    });
    await writeJson(path.join(root, "client", "package.json"), {
      name: "client",
      dependencies: { react: "^19.0.0" },
      devDependencies: { vite: "^8.0.0" },
    });
    await fs.writeFile(
      path.join(root, "client", "vite.config.ts"),
      "export default {}\n",
    );
    await writeJson(path.join(root, "client", "package-lock.json"), {
      lockfileVersion: 3,
    });
    await writeJson(path.join(root, "server", "package.json"), {
      name: "server",
      dependencies: { express: "^5.0.0" },
    });
    await writeJson(path.join(root, "server", "tsconfig.json"), {});

    const analysis = await projectAnalyzer.analyze(root);
    assert.equal(analysis.framework, "express-vite");
    assert.equal(analysis.installCommand, "npm run install:all");
    assert.equal(analysis.buildCommand, "npm run build");
    assert.equal(analysis.startCommand, "npm run start");
    const plan = runtimePlanner.plan(analysis);
    assert.ok(plan);
    assert.equal(plan.healthCheck, "/health");
    assert.equal(plan.installCommand, "npm run install:all");
  });

  // Live failing upload when still on disk
  try {
    await fs.access(uploadedDropbox);
    const live = await projectAnalyzer.analyze(uploadedDropbox);
    assert.ok(
      live.framework === "express-vite" ||
        (live.framework === "unknown" && live.startCommand),
      `expected runnable analysis, got ${live.framework} start=${live.startCommand}`,
    );
    const livePlan = runtimePlanner.plan(live);
    assert.ok(livePlan, "live dropbox-lite upload must receive a runtime plan");
    console.log(
      `live upload cde5eb0d: ${live.framework} → ${livePlan.baseImage}:${livePlan.exposedPort}`,
    );
  } catch (error) {
    if (
      error &&
      typeof error === "object" &&
      "code" in error &&
      error.code === "ENOENT"
    ) {
      console.log("live upload cde5eb0d: skipped (not on disk)");
    } else {
      throw error;
    }
  }

  console.log("analyzer-planner capability regression lock: PASS");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
