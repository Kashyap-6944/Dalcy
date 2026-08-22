/**
 * Regression: client/ + server/ monorepos (DropBox Lite style) must analyze
 * as express-vite with root install/build/start — not unknown.
 *
 * Run: npm run test:express-vite-monorepo
 */
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { projectAnalyzer } from "../backend/src/services/project-analyzer.service.ts";
import { runtimePlanner } from "../backend/src/services/runtime-planner.service.ts";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const uploadedDropbox = path.join(
  repoRoot,
  "backend",
  "uploads",
  "cde5eb0d-ccdc-447f-80c5-273d392c51d7",
  "project",
);

async function writeFixture(root: string) {
  await fs.mkdir(path.join(root, "client"), { recursive: true });
  await fs.mkdir(path.join(root, "server"), { recursive: true });

  await fs.writeFile(
    path.join(root, "package.json"),
    JSON.stringify(
      {
        name: "dropbox-lite",
        private: true,
        scripts: {
          "install:all":
            "npm install --prefix server && npm install --prefix client",
          build: "npm run build --prefix client && npm run build --prefix server",
          start: "npm run start --prefix server",
        },
      },
      null,
      2,
    ),
  );

  await fs.writeFile(
    path.join(root, "client", "package.json"),
    JSON.stringify(
      {
        name: "client",
        dependencies: { react: "^19.0.0", "react-dom": "^19.0.0" },
        devDependencies: { vite: "^8.0.0", typescript: "^5.0.0" },
      },
      null,
      2,
    ),
  );
  await fs.writeFile(
    path.join(root, "client", "vite.config.ts"),
    "export default {}\n",
  );
  await fs.writeFile(
    path.join(root, "client", "package-lock.json"),
    JSON.stringify({ name: "client", lockfileVersion: 3 }, null, 2),
  );

  await fs.writeFile(
    path.join(root, "server", "package.json"),
    JSON.stringify(
      {
        name: "server",
        dependencies: { express: "^5.0.0" },
        devDependencies: { typescript: "^5.0.0" },
      },
      null,
      2,
    ),
  );
  await fs.writeFile(
    path.join(root, "server", "tsconfig.json"),
    JSON.stringify({ compilerOptions: {} }, null, 2),
  );
}

async function main() {
  const fixtureRoot = await fs.mkdtemp(
    path.join(os.tmpdir(), "publy-express-vite-"),
  );

  try {
    await writeFixture(fixtureRoot);

    const analysis = await projectAnalyzer.analyze(fixtureRoot);
    assert.equal(analysis.framework, "express-vite");
    assert.equal(analysis.runtime, "node");
    assert.equal(analysis.language, "typescript");
    assert.equal(analysis.packageManager, "npm");
    assert.equal(analysis.installCommand, "npm run install:all");
    assert.equal(analysis.buildCommand, "npm run build");
    assert.equal(analysis.startCommand, "npm run start");
    assert.equal(analysis.port, 3000);
    assert.notEqual(analysis.confidence, "low");

    const plan = runtimePlanner.plan(analysis);
    assert.ok(plan, "planner must produce a plan for express-vite");
    assert.equal(plan.installCommand, "npm run install:all");
    assert.equal(plan.buildCommand, "npm run build");
    assert.equal(plan.startCommand, "npm run start");
    assert.equal(plan.exposedPort, 3000);
    assert.equal(plan.healthCheck, "/health");
    assert.equal(plan.environment.PORT, "3000");
    assert.equal(plan.environment.NODE_ENV, "production");

    try {
      await fs.access(uploadedDropbox);
      const live = await projectAnalyzer.analyze(uploadedDropbox);
      assert.equal(live.framework, "express-vite");
      assert.equal(live.installCommand, "npm run install:all");
      assert.equal(live.buildCommand, "npm run build");
      assert.equal(live.startCommand, "npm run start");
      const livePlan = runtimePlanner.plan(live);
      assert.ok(livePlan);
      assert.equal(livePlan.healthCheck, "/health");
      console.log("live upload cde5eb0d: express-vite OK");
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

    console.log("express-vite monorepo regression lock: PASS");
  } finally {
    await fs.rm(fixtureRoot, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
