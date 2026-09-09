/**
 * Nested application discovery regression lock.
 *
 * Covers conventional frontend/backend layouts, nested singles, false positives,
 * ambiguity, and the real Hospital Management fixture when present.
 *
 * Run: npm run test:nested-apps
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
import { dockerfileGenerator } from "../backend/src/services/dockerfile-generator.service.ts";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const hospitalFixture = path.join(
  repoRoot,
  "backend",
  "uploads",
  "665ebd10-9bad-4c07-b05a-2dfc5d565038",
  "project",
);

async function withTemp(run: (root: string) => Promise<void>) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "publy-nested-"));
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
  // 1. Root-level React/Vite unchanged
  await withTemp(async (root) => {
    await writeJson(path.join(root, "package.json"), {
      name: "vite-app",
      scripts: { build: "vite build", preview: "vite preview" },
      dependencies: { react: "^19.0.0" },
      devDependencies: { vite: "^8.0.0" },
    });
    const analysis = await projectAnalyzer.analyze(root);
    assert.equal(analysis.framework, "react-vite");
    assert.equal(analysis.structure?.layout ?? "root", "root");
    assert.ok(runtimePlanner.plan(analysis));
  });

  // 2. Conventional nested frontend/ + backend/ (Flask + Vue CLI)
  await withTemp(async (root) => {
    await writeJson(path.join(root, "frontend", "package.json"), {
      name: "fe",
      scripts: { build: "vue-cli-service build", serve: "vue-cli-service serve" },
      dependencies: { vue: "^3.5.0" },
      devDependencies: { "@vue/cli-service": "^5.0.0" },
    });
    await fs.mkdir(path.join(root, "backend"), { recursive: true });
    await fs.writeFile(
      path.join(root, "backend", "requirements.txt"),
      "Flask==3.1.0\n",
    );
    await fs.writeFile(
      path.join(root, "backend", "app.py"),
      "from flask import Flask\napp = Flask(__name__)\n",
    );

    const analysis = await projectAnalyzer.analyze(root);
    assert.equal(analysis.framework, "flask-spa");
    assert.equal(analysis.structure?.layout, "frontend-backend");
    assert.equal(analysis.frontendDirectory, "frontend");
    assert.equal(analysis.backendDirectory, "backend");
    const plan = runtimePlanner.plan(analysis);
    assert.ok(plan);
    assert.equal(plan.runtime, "python");
    assert.equal(plan.dockerfileTemplate, "python-spa.hbs");
    assert.ok(plan.spaFrontend);
    assert.equal(plan.spaFrontend.directory, "frontend");
    assert.equal(plan.exposedPort, 5000);
    const dockerfile = await dockerfileGenerator.renderContents(plan);
    assert.match(dockerfile, /FROM node:22-alpine AS frontend/);
    assert.match(dockerfile, /publy_flask_spa\.py/);
    assert.match(dockerfile, /COPY backend\//);
  });

  // 3. Nested Node app in app/
  await withTemp(async (root) => {
    await writeJson(path.join(root, "app", "package.json"), {
      name: "nested-node",
      scripts: { start: "node server.js" },
      dependencies: { express: "^5.0.0" },
    });
    await fs.writeFile(
      path.join(root, "app", "server.js"),
      "console.log('ok')\n",
    );
    const analysis = await projectAnalyzer.analyze(root);
    assert.equal(analysis.framework, "express");
    assert.equal(analysis.structure?.layout, "nested-single");
    assert.equal(analysis.applicationDirectory, "app");
    assert.match(analysis.installCommand ?? "", /--prefix app|\/app/);
    const plan = runtimePlanner.plan(analysis);
    assert.ok(plan);
  });

  // 4. Nested Python Flask in backend/ only
  await withTemp(async (root) => {
    await fs.mkdir(path.join(root, "backend"), { recursive: true });
    await fs.writeFile(
      path.join(root, "backend", "requirements.txt"),
      "Flask==3.0.0\n",
    );
    await fs.writeFile(
      path.join(root, "backend", "app.py"),
      "from flask import Flask\napp = Flask(__name__)\n",
    );
    const analysis = await projectAnalyzer.analyze(root);
    assert.equal(analysis.framework, "flask");
    assert.equal(analysis.structure?.layout, "nested-single");
    assert.equal(analysis.applicationDirectory, "backend");
    assert.match(analysis.installCommand ?? "", /backend\/requirements\.txt/);
    assert.match(analysis.startCommand, /cd backend/);
    const plan = runtimePlanner.plan(analysis);
    assert.ok(plan);
    const dockerfile = await dockerfileGenerator.renderContents(plan);
    assert.match(dockerfile, /\["sh","-c"/);
  });

  // 5. Arbitrary nested package.json must NOT be treated as an app
  await withTemp(async (root) => {
    await writeJson(path.join(root, "examples", "demo", "package.json"), {
      name: "example",
      scripts: { start: "node index.js" },
      dependencies: { express: "^5.0.0" },
    });
    await writeJson(path.join(root, "packages", "sdk", "package.json"), {
      name: "sdk",
      scripts: { start: "node index.js" },
    });
    await fs.writeFile(path.join(root, "README.md"), "# lib\n");
    const analysis = await projectAnalyzer.analyze(root);
    assert.equal(analysis.framework, "unknown");
    assert.equal(analysis.runtime, "unknown");
    assert.equal(runtimePlanner.plan(analysis), null);
  });

  // 6. Ambiguous: two frontends + backend → clear failure (not unknown collapse)
  await withTemp(async (root) => {
    await writeJson(path.join(root, "frontend", "package.json"), {
      name: "fe1",
      scripts: { build: "vite build" },
      dependencies: { react: "^19.0.0" },
      devDependencies: { vite: "^8.0.0" },
    });
    await writeJson(path.join(root, "client", "package.json"), {
      name: "fe2",
      scripts: { build: "vite build" },
      dependencies: { react: "^19.0.0" },
      devDependencies: { vite: "^8.0.0" },
    });
    await fs.mkdir(path.join(root, "backend"), { recursive: true });
    await fs.writeFile(
      path.join(root, "backend", "requirements.txt"),
      "Flask==3.0.0\n",
    );
    await fs.writeFile(
      path.join(root, "backend", "app.py"),
      "from flask import Flask\napp = Flask(__name__)\n",
    );
    const analysis = await projectAnalyzer.analyze(root);
    assert.equal(analysis.framework, "unknown");
    assert.equal(analysis.structure?.layout, "ambiguous");
    assert.ok(analysis.discoveryError);
    assert.equal(runtimePlanner.plan(analysis), null);
    assert.match(describePlanFailure(analysis), /Multiple conventional|cannot safely/i);
    assert.doesNotMatch(
      describePlanFailure(analysis),
      /^Detected:\n {2}Language: unknown\n {2}Package manager: unknown\n {2}Framework: unknown$/m,
    );
  });

  // 7. Existing monorepo with root orchestrator still express-vite
  await withTemp(async (root) => {
    await writeJson(path.join(root, "package.json"), {
      name: "mono",
      scripts: {
        "install:all":
          "npm install --prefix server && npm install --prefix client",
        build: "npm run build --prefix client",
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
    await writeJson(path.join(root, "server", "package.json"), {
      name: "server",
      dependencies: { express: "^5.0.0" },
    });
    const analysis = await projectAnalyzer.analyze(root);
    assert.equal(analysis.framework, "express-vite");
    assert.ok(runtimePlanner.plan(analysis));
  });

  // 8. Hospital Management real fixture
  try {
    await fs.access(hospitalFixture);
    const analysis = await projectAnalyzer.analyze(hospitalFixture);
    assert.equal(analysis.framework, "flask-spa", `got ${analysis.framework}`);
    assert.equal(analysis.frontendDirectory, "frontend");
    assert.equal(analysis.backendDirectory, "backend");
    const fe = analysis.structure?.applications.find(
      (a) => a.directory === "frontend",
    );
    const be = analysis.structure?.applications.find(
      (a) => a.directory === "backend",
    );
    assert.equal(fe?.framework, "vue-cli");
    assert.equal(be?.framework, "flask");
    const plan = runtimePlanner.plan(analysis);
    assert.ok(plan);
    assert.equal(plan.dockerfileTemplate, "python-spa.hbs");
    assert.equal(plan.spaFrontend?.rewriteLocalApiBaseUrl, true);
    const dockerfile = await dockerfileGenerator.renderContents(plan);
    assert.match(dockerfile, /127\.0\.0\.1:5000/);
    console.log(
      `hospital fixture: ${analysis.framework} → ${plan.baseImage}:${plan.exposedPort}`,
    );
  } catch (error) {
    if (
      error &&
      typeof error === "object" &&
      "code" in error &&
      error.code === "ENOENT"
    ) {
      console.log("hospital fixture: skipped (not on disk)");
    } else {
      throw error;
    }
  }

  console.log("nested application discovery regression lock: PASS");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
