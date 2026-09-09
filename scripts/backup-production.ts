/**
 * Operator-triggered backup using the documented procedures.
 *
 *   npm run backup:production
 *   PUBLY_BACKUP_DIR=/var/backups/publy npm run backup:production
 *
 * Never prints secrets. Fails if postgres is not running.
 */
import fs from "node:fs";
import fsPromises from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { loadProductionEnvFile } from "./ops/load-production-env.ts";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const composeFile = path.join(repoRoot, "docker-compose.prod.yml");

function run(
  command: string,
  args: string[],
  opts: { cwd?: string } = {},
): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    const child = spawn(command, args, {
      cwd: opts.cwd ?? repoRoot,
      stdio: ["ignore", "pipe", "pipe"],
      shell: process.platform === "win32",
    });
    let stdout = "";
    let stderr = "";
    child.stdout?.on("data", (chunk) => {
      stdout += String(chunk);
    });
    child.stderr?.on("data", (chunk) => {
      stderr += String(chunk);
    });
    child.on("error", (error) => resolve({ code: 1, stdout, stderr: error.message }));
    child.on("close", (code) => resolve({ code: code ?? 1, stdout, stderr }));
  });
}

async function main() {
  const loaded = await loadProductionEnvFile(repoRoot);
  const dest =
    process.env.PUBLY_BACKUP_DIR?.trim() ||
    (process.platform === "win32"
      ? path.join(os.tmpdir(), "publy-backups")
      : "/var/backups/publy");
  await fsPromises.mkdir(dest, { recursive: true });
  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
  const dumpPath = path.join(dest, `publy-${stamp}.dump`);

  console.log("Publy backup\n");
  console.log(`Destination: ${dest}`);

  const health = await run("docker", [
    "inspect",
    "-f",
    "{{.State.Health.Status}}",
    "publy-postgres",
  ]);
  if (health.code !== 0 || health.stdout.trim() !== "healthy") {
    console.error("publy-postgres is not healthy. Start the production stack first.");
    process.exitCode = 1;
    return;
  }

  const user = loaded.env.POSTGRES_USER || "publy";
  const db = loaded.env.POSTGRES_DB || "publy";
  const dumpCode = await new Promise<number>((resolve) => {
    const out = fs.createWriteStream(dumpPath);
    const child = spawn(
      "docker",
      [
        "compose",
        "--env-file",
        loaded.path,
        "-f",
        composeFile,
        "exec",
        "-T",
        "postgres",
        "pg_dump",
        "-U",
        user,
        "-d",
        db,
        "--no-owner",
        "--format=custom",
      ],
      { cwd: repoRoot, stdio: ["ignore", "pipe", "pipe"], shell: process.platform === "win32" },
    );
    let stderr = "";
    child.stdout?.pipe(out);
    child.stderr?.on("data", (chunk) => {
      stderr += String(chunk);
    });
    child.on("error", (error) => {
      stderr += error.message;
      resolve(1);
    });
    child.on("close", (code) => {
      out.end(() => resolve(code ?? 1));
      if (code !== 0 && stderr.trim()) {
        console.error(stderr.trim());
      }
    });
  });
  if (dumpCode !== 0) {
    console.error("pg_dump failed.");
    await fsPromises.unlink(dumpPath).catch(() => undefined);
    process.exitCode = 1;
    return;
  }
  const stat = await fsPromises.stat(dumpPath);
  console.log(`PostgreSQL dump: ${dumpPath} (${stat.size} bytes)`);

  const volumes = await run("docker", ["volume", "ls", "--format", "{{.Name}}"]);
  const storage = volumes.stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((name) => name.endsWith("_publy_storage") || name === "publy_publy_storage");
  if (storage) {
    const tarball = path.join(dest, `storage-${stamp}.tgz`).replace(/\\/g, "/");
    const archive = await run("docker", [
      "run",
      "--rm",
      "-v",
      `${storage}:/from:ro`,
      "-v",
      `${dest.replace(/\\/g, "/")}:/to`,
      "alpine",
      "tar",
      "czf",
      `/to/${path.basename(tarball)}`,
      "-C",
      "/from",
      ".",
    ]);
    if (archive.code === 0) {
      console.log(`Storage archive: ${tarball}`);
    } else {
      console.log("Storage archive skipped:");
      console.log(archive.stderr.trim() || archive.stdout.trim());
    }
  } else {
    console.log("Storage volume not found — skipped file backup.");
  }

  console.log("\nBackup finished. Keep this directory off the Publy host when you can.");
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
