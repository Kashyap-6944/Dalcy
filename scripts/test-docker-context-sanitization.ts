/**
 * Docker build-context sanitization regression lock.
 *
 * The deployment pipeline must exclude generated artifacts even when the
 * archive came from a dashboard/API ZIP that bypassed CLI packaging.
 *
 * Run: npm run test:docker-context
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { dockerfileGenerator } from "../backend/src/services/dockerfile-generator.service.ts";
import { extractProjectArchive } from "../backend/src/services/extractor.service.ts";
import {
  formatByteSize,
  planProjectPackaging,
  renderDockerignore,
  sanitizeProjectTree,
  writeDeploymentDockerignore,
} from "../backend/src/services/packaging-exclusions.service.ts";
import { projectAnalyzer } from "../backend/src/services/project-analyzer.service.ts";
import { runtimePlanner } from "../backend/src/services/runtime-planner.service.ts";
import {
  createProjectArchive,
} from "../publy-cli/services/zip.ts";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const apiUrl = process.env.PUBLY_API_URL ?? "http://localhost:4000";
const appBaseUrl = (process.env.PUBLIC_APP_BASE_URL ?? "http://localhost:3000").replace(
  /\/$/,
  "",
);

const EMPTY_PNPM_LOCK = `lockfileVersion: '9.0'

settings:
  autoInstallPeers: true
  excludeLinksFromLockfile: false

importers:
  .: {}
`;

const HEALTH_SERVER = `const http = require("http");
const port = Number(process.env.PORT) || 3000;
const server = http.createServer((req, res) => {
  const url = req.url || "/";
  if (url === "/health" || url === "/") {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ ok: true, manager: "pnpm" }));
    return;
  }
  res.writeHead(404);
  res.end();
});
server.listen(port, "0.0.0.0");
`;

async function withTemp(run: (root: string) => Promise<void>) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "publy-ctx-"));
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

async function listFiles(root: string): Promise<string[]> {
  const plan = await planProjectPackaging(root, { applyExclusions: false });
  return plan.included;
}

function listZipEntries(zipPath: string): string[] {
  const output = execFileSync("tar", ["-tf", zipPath], { encoding: "utf8" });
  return output
    .split(/\r?\n/)
    .map((line) =>
      line.trim().replace(/\\/g, "/").replace(/^\.\//, "").replace(/\/$/, ""),
    )
    .filter(Boolean);
}

function delay(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function treeBytes(root: string, files: string[]): Promise<number> {
  let total = 0;
  for (const relative of files) {
    try {
      total += (await fs.stat(path.join(root, ...relative.split("/")))).size;
    } catch {
      // skip
    }
  }
  return total;
}

async function seedPnpmFixture(root: string, options?: { nested?: boolean }) {
  await write(
    root,
    "package.json",
    `${JSON.stringify(
      {
        name: "pnpm-mods",
        private: true,
        packageManager: "pnpm@10.17.1",
        scripts: { start: "node server.js" },
      },
      null,
      2,
    )}\n`,
  );
  await write(root, "pnpm-lock.yaml", EMPTY_PNPM_LOCK);
  await write(root, "pnpm-workspace.yaml", "packages:\n  - packages/*\n");
  await write(root, "server.js", HEALTH_SERVER);
  await write(root, "src/index.js", "export const ok = true;\n");
  await write(root, ".env.example", "TOKEN=\n");
  await write(root, ".env.local", "TOKEN=secret\n");
  await write(root, "node_modules/left-pad/index.js", "module.exports = 1;\n".repeat(40));
  await write(
    root,
    "node_modules/.pnpm/left-pad@1.0.0/node_modules/left-pad/index.js",
    "nested-store",
  );
  if (options?.nested !== false) {
    await write(
      root,
      "packages/web/package.json",
      `${JSON.stringify({ name: "web", private: true }, null, 2)}\n`,
    );
    await write(
      root,
      "packages/web/node_modules/lodash/index.js",
      "module.exports = {};\n",
    );
  }
}

async function main() {
  let beforeContextFiles = 0;
  let afterContextFiles = 0;
  let beforeContextBytes = 0;
  let afterContextBytes = 0;

  // A + C. pnpm project with root node_modules; pin pnpm@10.17.1
  await withTemp(async (root) => {
    await seedPnpmFixture(root, { nested: false });

    const dirty = await planProjectPackaging(root, { applyExclusions: false });
    beforeContextFiles = dirty.includedFileCount;
    beforeContextBytes = await treeBytes(root, dirty.included);

    const result = await sanitizeProjectTree(root);
    const remaining = await listFiles(root);
    afterContextFiles = remaining.length;
    afterContextBytes = result.includedBytes;

    assert.ok(
      !remaining.some((p) => p.split("/").includes("node_modules")),
      "root node_modules must not reach Docker context",
    );
    assert.ok(remaining.includes("package.json"));
    assert.ok(remaining.includes("pnpm-lock.yaml"));
    assert.ok(remaining.includes("pnpm-workspace.yaml"));
    assert.ok(remaining.includes("server.js"));
    assert.ok(remaining.includes("src/index.js"));
    assert.ok(result.excludedFileCount >= 2);

    const dockerignore = await writeDeploymentDockerignore(root);
    assert.match(dockerignore, /^node_modules$/m);
    assert.match(dockerignore, /^\*\*\/node_modules$/m);

    const analysis = await projectAnalyzer.analyze(root);
    const plan = runtimePlanner.plan(analysis);
    assert.ok(plan);
    assert.equal(plan.packageManager, "pnpm");
    assert.equal(plan.packageManagerVersion, "10.17.1");
    assert.equal(plan.packageManagerVersionSource, "packageManager-field");
    assert.match(plan.provisionCommands[0] ?? "", /corepack prepare pnpm@10\.17\.1/);

    const dockerfile = await dockerfileGenerator.renderContents(plan);
    assert.match(dockerfile, /^ENV CI=true$/m);
    assert.ok(
      dockerfile.indexOf("ENV CI=true") < dockerfile.indexOf("RUN pnpm install"),
      "CI=true must be set before pnpm install",
    );
    assert.match(dockerfile, /corepack prepare pnpm@10\.17\.1/);
  });

  // B. nested node_modules in a pnpm workspace
  await withTemp(async (root) => {
    await seedPnpmFixture(root, { nested: true });
    const result = await sanitizeProjectTree(root);
    const remaining = await listFiles(root);
    assert.ok(remaining.includes("packages/web/package.json"));
    assert.ok(
      !remaining.some((p) => p.split("/").includes("node_modules")),
      "nested node_modules must be excluded",
    );
    assert.ok(result.excludedFileCount >= 3);
    const dockerignore = renderDockerignore();
    assert.match(dockerignore, /^\*\*\/node_modules$/m);
  });

  // D. CLI packaging and API ZIP extraction apply the same exclusions
  await withTemp(async (root) => {
    await seedPnpmFixture(root, { nested: true });
    await write(root, "src/build/widget.ts", "export const widget = true;\n");
    await write(root, "app/dist/schema.py", "schema = {}\n");
    await write(root, "env/settings.py", "not a venv\n");

    const cliPlan = await planProjectPackaging(root);
    const cliArchive = await createProjectArchive(root);
    try {
      const cliEntries = new Set(listZipEntries(cliArchive.zipPath));
      for (const relative of cliPlan.included) {
        assert.ok(cliEntries.has(relative), `CLI zip missing ${relative}`);
      }
      assert.ok(![...cliEntries].some((p) => p.split("/").includes("node_modules")));
    } finally {
      await cliArchive.cleanup();
    }

    const dirtyArchive = await createProjectArchive(root, { applyExclusions: false });
    const extractRoot = await fs.mkdtemp(path.join(os.tmpdir(), "publy-extract-"));
    try {
      const zipPath = path.join(extractRoot, "project.zip");
      await fs.copyFile(dirtyArchive.zipPath, zipPath);
      const extracted = await extractProjectArchive({
        deploymentId: "test-sanitize-extract",
        zipPath,
        deploymentDir: extractRoot,
      });
      const apiRemaining = new Set(await listFiles(extracted.projectPath));
      assert.deepEqual(
        [...apiRemaining].sort(),
        [...cliPlan.included].sort(),
        "API/dashboard extraction must keep the same files as CLI packaging",
      );
      assert.ok(
        !extracted.sanitization.included.some((p) =>
          p.split("/").includes("node_modules"),
        ),
      );
    } finally {
      await dirtyArchive.cleanup();
      await fs.rm(extractRoot, { recursive: true, force: true });
    }
  });

  // E. src/build and src/dist survive
  await withTemp(async (root) => {
    await write(root, "src/build/widget.ts", "export const widget = true;\n");
    await write(root, "src/dist/catalog.ts", "export const catalog = [];\n");
    await write(root, "package.json", '{"name":"src-dirs"}\n');
    const remaining = new Set((await sanitizeProjectTree(root)).included);
    assert.ok(remaining.has("src/build/widget.ts"));
    assert.ok(remaining.has("src/dist/catalog.ts"));
    const ignore = renderDockerignore();
    assert.match(ignore, /^!src\/build$/m);
    assert.match(ignore, /^!src\/dist$/m);
  });

  // F. app/build and app/dist survive
  await withTemp(async (root) => {
    await write(root, "app/build/pipeline.py", "def run():\n    return 1\n");
    await write(root, "app/dist/schema.py", "schema = {}\n");
    await write(root, "requirements.txt", "fastapi\n");
    const remaining = new Set((await sanitizeProjectTree(root)).included);
    assert.ok(remaining.has("app/build/pipeline.py"));
    assert.ok(remaining.has("app/dist/schema.py"));
  });

  // G. env/ without venv markers survives
  await withTemp(async (root) => {
    await write(root, "env/settings.py", "DEBUG = True\n");
    await write(root, "app/main.py", "print('ok')\n");
    const remaining = new Set((await sanitizeProjectTree(root)).included);
    assert.ok(remaining.has("env/settings.py"));
  });

  // H. real Python virtualenv is excluded
  await withTemp(async (root) => {
    await write(root, "env/pyvenv.cfg", "home = /usr\n");
    await write(root, "env/lib/python3.12/site-packages/x.py", "x\n");
    await write(root, ".venv/pyvenv.cfg", "home = /usr\n");
    await write(root, "app/main.py", "print('ok')\n");
    const result = await sanitizeProjectTree(root);
    assert.ok(result.included.includes("app/main.py"));
    assert.ok(!result.included.some((p) => p.startsWith("env/")));
    assert.ok(!result.included.some((p) => p.startsWith(".venv/")));
    const ignore = await writeDeploymentDockerignore(
      root,
      result.contextualIgnorePaths,
    );
    assert.match(ignore, /^env$/m);
    assert.match(ignore, /^\.venv$/m);
  });

  // I + J. .env.example kept, .env.local excluded
  await withTemp(async (root) => {
    await write(root, ".env.example", "TOKEN=\n");
    await write(root, ".env.local", "TOKEN=secret\n");
    await write(root, ".env", "TOKEN=secret\n");
    await write(root, "package.json", '{"name":"env-files"}\n');
    const remaining = new Set((await sanitizeProjectTree(root)).included);
    assert.ok(remaining.has(".env.example"));
    assert.ok(!remaining.has(".env.local"));
    assert.ok(!remaining.has(".env"));
    const ignore = renderDockerignore();
    assert.match(ignore, /^\.env\.local$/m);
    assert.match(ignore, /^!\.env\.example$/m);
  });

  // K. generated Node Dockerfile sets CI=true before install
  await withTemp(async (root) => {
    await seedPnpmFixture(root, { nested: false });
    await sanitizeProjectTree(root);
    const plan = runtimePlanner.plan(await projectAnalyzer.analyze(root));
    assert.ok(plan);
    const dockerfile = await dockerfileGenerator.renderContents(plan);
    assert.match(dockerfile, /^ENV CI=true$/m);
    assert.match(dockerfile, /^ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0$/m);
    const ciIdx = dockerfile.indexOf("ENV CI=true");
    const installIdx = dockerfile.indexOf("RUN pnpm install");
    assert.ok(ciIdx >= 0 && installIdx > ciIdx);
  });

  console.log("docker-context sanitization unit: PASS");
  console.log("Build context metrics (pnpm fixture with node_modules)");
  console.log(`  files before: ${beforeContextFiles}`);
  console.log(`  files after:  ${afterContextFiles}`);
  console.log(`  size before:  ${formatByteSize(beforeContextBytes)} (${beforeContextBytes} bytes)`);
  console.log(`  size after:   ${formatByteSize(afterContextBytes)} (${afterContextBytes} bytes)`);

  if (!(await backendReachable()) || !(await frontendReachable())) {
    console.log("docker-context e2e: skipped (backend/frontend not running)");
    return;
  }

  // L. Live pnpm deploy from a dirty ZIP that still contains node_modules
  await withTemp(async (root) => {
      await seedPnpmFixture(root, { nested: false });
      const dirty = await createProjectArchive(root, { applyExclusions: false });
    try {
      assert.ok(
        listZipEntries(dirty.zipPath).some((p) => p.includes("node_modules")),
        "live fixture ZIP must include node_modules",
      );

      const uploaded = await uploadZip(dirty.zipPath, "pnpm-nm");
      const deploymentId = uploaded.deploymentId;
      const extractedProject = path.join(
        repoRoot,
        "backend",
        "uploads",
        deploymentId,
        "project",
      );
      try {
        const remaining = await listFiles(extractedProject);
        assert.ok(
          !remaining.some((p) => p.split("/").includes("node_modules")),
          "extracted API upload must drop node_modules before Docker build",
        );

        await startDeployment(deploymentId);
        await waitForRunning(deploymentId);

        const dockerfilePath = path.join(
          repoRoot,
          "backend",
          "generated",
          deploymentId,
          "Dockerfile",
        );
        const dockerfile = await fs.readFile(dockerfilePath, "utf8");
        assert.match(dockerfile, /^ENV CI=true$/m);
        assert.match(dockerfile, /corepack prepare pnpm@10\.17\.1/);
        assert.ok(dockerfile.indexOf("ENV CI=true") < dockerfile.indexOf("RUN pnpm install"));

        const logs = await fetchLogs(deploymentId);
        const joined = logs.join("\n");
        assert.match(joined, /Packaging deployment context/);
        assert.match(joined, /CI mode: enabled/);
        assert.match(joined, /Package manager: pnpm@10\.17\.1/);
        assert.match(joined, /Provisioning: corepack/);

        const slug = uploaded.applicationName ?? "pnpm-nm";
        const publicRes = await fetch(`${appBaseUrl}/p/${slug}/`, {
          headers: { cookie: `publy_launch_${slug}=1` },
          redirect: "follow",
        });
        assert.equal(publicRes.status, 200, `public /p/${slug}/ must respond`);
        const text = await publicRes.text();
        assert.match(text, /"ok":true/);
        console.log(
          `docker-context e2e: PASS (deployment ${deploymentId} slug=${slug})`,
        );
      } finally {
        await deleteDeployment(deploymentId);
      }
    } finally {
      await dirty.cleanup();
    }
  });

  console.log("docker-context sanitization regression lock: PASS");
}

async function backendReachable() {
  for (let i = 0; i < 8; i += 1) {
    try {
      const response = await fetch(`${apiUrl}/health`, {
        signal: AbortSignal.timeout(3_000),
      });
      if (response.ok) return true;
    } catch {
      // retry
    }
    await delay(400);
  }
  return false;
}

async function frontendReachable() {
  for (let i = 0; i < 8; i += 1) {
    try {
      const response = await fetch(appBaseUrl, {
        signal: AbortSignal.timeout(3_000),
      });
      if (response.status > 0) return true;
    } catch {
      // retry
    }
    await delay(400);
  }
  return false;
}

async function uploadZip(zipPath: string, name: string) {
  const bytes = await fs.readFile(zipPath);
  const form = new FormData();
  form.append("applicationName", name);
  form.append(
    "project",
    new Blob([new Uint8Array(bytes)], { type: "application/zip" }),
    "project.zip",
  );
  const response = await fetch(`${apiUrl}/upload`, {
    method: "POST",
    body: form,
  });
  const body = (await response.json()) as {
    success?: boolean;
    deploymentId?: string;
    applicationName?: string;
    error?: string;
  };
  if (!response.ok || !body.deploymentId) {
    throw new Error(`upload failed ${response.status}: ${JSON.stringify(body)}`);
  }
  return {
    deploymentId: body.deploymentId,
    applicationName: body.applicationName,
  };
}

async function startDeployment(deploymentId: string) {
  const response = await fetch(`${apiUrl}/deploy/${deploymentId}/run`, {
    method: "POST",
  });
  if (!response.ok) {
    throw new Error(`deploy run failed ${response.status}: ${await response.text()}`);
  }
}

async function fetchLogs(deploymentId: string): Promise<string[]> {
  const response = await fetch(`${apiUrl}/deploy/${deploymentId}/logs`);
  const body = (await response.json()) as Array<{ message?: string }> | {
    logs?: Array<{ message?: string }>;
  };
  const entries = Array.isArray(body) ? body : body.logs ?? [];
  return entries.map((entry) => entry.message ?? "");
}

async function deleteDeployment(id: string) {
  await fetch(`${apiUrl}/deploy/${id}`, { method: "DELETE" }).catch(() => undefined);
}

async function waitForRunning(id: string) {
  const deadline = Date.now() + 180_000;
  while (Date.now() < deadline) {
    const response = await fetch(`${apiUrl}/deploy/${id}`);
    const body = (await response.json()) as {
      deployment?: { status?: string };
    };
    if (body.deployment?.status === "RUNNING") return;
    if (body.deployment?.status === "FAILED") {
      throw new Error(`Deployment FAILED: ${JSON.stringify(body)}`);
    }
    await delay(1_000);
  }
  throw new Error("Deployment did not reach RUNNING");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
