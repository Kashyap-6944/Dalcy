/**
 * Packaging exclusion regression lock.
 *
 * Run: npm run test:packaging
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { planProjectPackaging } from "../publy-cli/services/packaging-exclusions.ts";
import {
  createProjectArchive,
  formatArchiveSize,
} from "../publy-cli/services/zip.ts";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const insightApi = path.join(
  repoRoot,
  "backend",
  "uploads",
  "e01420f6-58f3-457e-9cc1-2488737c8578",
  "project",
);

async function withTemp(run: (root: string) => Promise<void>) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "publy-pack-"));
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

function listZipEntries(zipPath: string): string[] {
  const output = execFileSync("tar", ["-tf", zipPath], { encoding: "utf8" });
  return output
    .split(/\r?\n/)
    .map((line) => line.trim().replace(/\\/g, "/").replace(/^\.\//, "").replace(/\/$/, ""))
    .filter(Boolean);
}

async function main() {
  // 1. Python fixture: source kept, local env/caches dropped
  await withTemp(async (root) => {
    await write(root, "app/main.py", "from fastapi import FastAPI\napp = FastAPI()\n");
    await write(root, "app/routers.py", "router = None\n");
    await write(root, "requirements.txt", "fastapi\n");
    await write(root, ".venv/pyvenv.cfg", "home = /usr\n");
    await write(root, ".venv/lib/python3.12/site-packages/foo.py", "x = 1\n");
    await write(root, "venv/pyvenv.cfg", "home = /usr\n");
    await write(root, "venv/lib/python3.12/site-packages/bar.py", "x = 1\n");
    await write(root, "app/__pycache__/main.cpython-312.pyc", "cache");
    await write(root, "app/orphan.pyc", "bytecode");
    await write(root, ".pytest_cache/v/cache/nodeids", "[]");
    await write(root, "dist/app-1.0.0.tar.gz", "wheel");
    await write(root, "build/lib/app/main.py", "generated");
    await write(root, ".env", "SECRET=do-not-upload\n");
    await write(root, ".env.example", "SECRET=\n");

    const plan = await planProjectPackaging(root);
    const included = new Set(plan.included);

    assert.ok(included.has("app/main.py"));
    assert.ok(included.has("app/routers.py"));
    assert.ok(included.has("requirements.txt"));
    assert.ok(included.has(".env.example"));

    assert.ok(![...included].some((p) => p.startsWith(".venv/")));
    assert.ok(![...included].some((p) => p.startsWith("venv/")));
    assert.ok(![...included].some((p) => p.includes("__pycache__")));
    assert.ok(![...included].some((p) => p.endsWith(".pyc")));
    assert.ok(![...included].some((p) => p.startsWith(".pytest_cache/")));
    assert.ok(![...included].some((p) => p.startsWith("dist/")));
    assert.ok(![...included].some((p) => p.startsWith("build/")));
    assert.ok(!included.has(".env"));

    const archive = await createProjectArchive(root);
    try {
      const entries = new Set(listZipEntries(archive.zipPath));
      assert.ok(entries.has("app/main.py"));
      assert.ok(entries.has("requirements.txt"));
      assert.ok(![...entries].some((p) => p.startsWith(".venv")));
      assert.ok(!entries.has(".env"));
    } finally {
      await archive.cleanup();
    }
  });

  // 2. Node fixture: source kept, JS artifacts dropped
  await withTemp(async (root) => {
    await write(root, "src/index.ts", "export const x = 1;\n");
    await write(root, "package.json", '{"name":"demo"}\n');
    await write(root, "node_modules/left-pad/index.js", "module.exports = 1;\n");
    await write(root, ".next/cache/webpack.js", "cache");
    await write(root, ".git/HEAD", "ref: refs/heads/main\n");
    await write(root, ".env", "TOKEN=secret\n");
    await write(root, "dist/index.js", "generated");
    await write(root, "build/output.js", "generated");

    const plan = await planProjectPackaging(root);
    const included = new Set(plan.included);

    assert.ok(included.has("src/index.ts"));
    assert.ok(included.has("package.json"));
    assert.ok(![...included].some((p) => p.startsWith("node_modules/")));
    assert.ok(![...included].some((p) => p.startsWith(".next/")));
    assert.ok(![...included].some((p) => p.startsWith(".git/")));
    assert.ok(!included.has(".env"));
    assert.ok(![...included].some((p) => p.startsWith("dist/")));
    assert.ok(![...included].some((p) => p.startsWith("build/")));
  });

  // 3. Legitimate source dirs named build/dist/env must survive
  await withTemp(async (root) => {
    await write(root, "src/build/widget.ts", "export const widget = true;\n");
    await write(root, "src/dist/catalog.ts", "export const catalog = [];\n");
    await write(root, "app/build/pipeline.py", "def run():\n    return 1\n");
    await write(root, "app/dist/schema.py", "schema = {}\n");
    await write(root, "src/env/settings.py", "DEBUG = True\n");
    await write(root, "app/env/config.py", "NAME = 'app'\n");
    await write(root, "package.json", '{"name":"source-dirs"}\n');

    const plan = await planProjectPackaging(root);
    const included = new Set(plan.included);

    assert.ok(included.has("src/build/widget.ts"), "src/build must remain");
    assert.ok(included.has("src/dist/catalog.ts"), "src/dist must remain");
    assert.ok(included.has("app/build/pipeline.py"), "app/build must remain");
    assert.ok(included.has("app/dist/schema.py"), "app/dist must remain");
    assert.ok(included.has("src/env/settings.py"), "src/env must remain");
    assert.ok(included.has("app/env/config.py"), "app/env must remain");
    assert.ok(included.has("package.json"));

    const archive = await createProjectArchive(root);
    try {
      const entries = new Set(listZipEntries(archive.zipPath));
      assert.ok(entries.has("src/build/widget.ts"));
      assert.ok(entries.has("src/dist/catalog.ts"));
      assert.ok(entries.has("app/build/pipeline.py"));
      assert.ok(entries.has("app/dist/schema.py"));
    } finally {
      await archive.cleanup();
    }
  });

  // 4. Root env/ is excluded only when it looks like a Python virtualenv
  await withTemp(async (root) => {
    await write(root, "env/settings.py", "not a venv\n");
    await write(root, "app/main.py", "print('ok')\n");
    const kept = await planProjectPackaging(root);
    assert.ok(kept.included.includes("env/settings.py"));
  });

  await withTemp(async (root) => {
    await write(root, "env/pyvenv.cfg", "home = /usr\n");
    await write(root, "env/lib/python3.12/site-packages/x.py", "x\n");
    await write(root, "app/main.py", "print('ok')\n");
    const dropped = await planProjectPackaging(root);
    assert.ok(dropped.included.includes("app/main.py"));
    assert.ok(!dropped.included.some((p) => p.startsWith("env/")));
  });

  // 5. InsightAPI with .venv — measured before/after
  try {
    await fs.access(insightApi);
    const before = await planProjectPackaging(insightApi, { applyExclusions: false });
    const after = await planProjectPackaging(insightApi);
    const beforeZip = await createProjectArchive(insightApi, {
      applyExclusions: false,
    });
    const afterZip = await createProjectArchive(insightApi);
    try {
      const reduction =
        beforeZip.sizeBytes === 0
          ? 0
          : ((beforeZip.sizeBytes - afterZip.sizeBytes) / beforeZip.sizeBytes) * 100;

      console.log("InsightAPI packaging metrics");
      console.log(`  file count before exclusion: ${before.includedFileCount}`);
      console.log(`  file count after exclusion:  ${after.includedFileCount}`);
      console.log(
        `  archive size before:         ${formatArchiveSize(beforeZip.sizeBytes)} (${beforeZip.sizeBytes} bytes)`,
      );
      console.log(
        `  archive size after:          ${formatArchiveSize(afterZip.sizeBytes)} (${afterZip.sizeBytes} bytes)`,
      );
      console.log(`  size reduction:              ${reduction.toFixed(2)}%`);

      assert.ok(after.included.includes("app/main.py"));
      assert.ok(after.included.includes("app/routers.py"));
      assert.ok(after.included.includes("requirements.txt"));
      assert.ok(!after.included.some((p) => p.startsWith(".venv/")));
      assert.ok(after.includedFileCount < before.includedFileCount);
      assert.ok(afterZip.sizeBytes < beforeZip.sizeBytes);

      const entries = listZipEntries(afterZip.zipPath);
      assert.ok(!entries.some((p) => p.startsWith(".venv")));
    } finally {
      await beforeZip.cleanup();
      await afterZip.cleanup();
    }
  } catch (error) {
    if (
      error &&
      typeof error === "object" &&
      "code" in error &&
      error.code === "ENOENT"
    ) {
      console.log("InsightAPI live project: skipped (not on disk)");
    } else {
      throw error;
    }
  }

  console.log("packaging exclusion regression lock: PASS");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
