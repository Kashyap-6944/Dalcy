/**
 * Verify backup configuration without claiming backups exist.
 *
 *   npm run verify:backup
 *   PUBLY_BACKUP_DIR=/var/backups/publy npm run verify:backup
 */
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { loadProductionEnvFile } from "./ops/load-production-env.ts";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function run(args: string[]): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    const child = spawn("docker", args, {
      cwd: repoRoot,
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

function mark(ok: boolean, label: string, detail?: string) {
  console.log(`${ok ? "✓" : "✗"} ${label}${detail ? ` — ${detail}` : ""}`);
  if (!ok) {
    process.exitCode = 1;
  }
}

async function main() {
  console.log("Publy backup verification\n");
  console.log("This does not prove a backup file exists unless you pass a path.\n");

  try {
    await loadProductionEnvFile(repoRoot);
    mark(true, ".env.production readable");
  } catch (error) {
    mark(false, ".env.production readable", error instanceof Error ? error.message : String(error));
  }

  const volumes = await run(["volume", "ls", "--format", "{{.Name}}"]);
  const names = volumes.stdout.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const postgres = names.filter((name) => name.includes("postgres"));
  const storage = names.filter((name) => name.includes("storage"));
  const caddy = names.filter((name) => name.includes("caddy"));

  mark(
    postgres.length > 0,
    "PostgreSQL volume identifiable",
    postgres.join(", ") || "not created yet (compose up first)",
  );
  mark(
    storage.length > 0,
    "Storage volume identifiable",
    storage.join(", ") || "not created yet (compose up first)",
  );
  if (caddy.length > 0) {
    mark(true, "Caddy data volume identifiable", caddy.join(", "));
  }

  const pg = await run(["inspect", "-f", "{{.State.Health.Status}}", "publy-postgres"]);
  mark(
    pg.code === 0 && pg.stdout.trim() === "healthy",
    "PostgreSQL reachable",
    pg.code === 0 ? pg.stdout.trim() : "publy-postgres is not running",
  );

  const dest =
    process.env.PUBLY_BACKUP_DIR?.trim() ||
    (process.platform === "win32"
      ? path.join(os.tmpdir(), "publy-backups")
      : "/var/backups/publy");

  try {
    await fs.mkdir(dest, { recursive: true });
    const probe = path.join(dest, `.publy-backup-probe-${Date.now()}`);
    await fs.writeFile(probe, "ok", "utf8");
    await fs.unlink(probe);
    mark(true, "Backup destination writable", dest);
  } catch (error) {
    mark(
      false,
      "Backup destination writable",
      `${dest}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }

  const existing = process.env.PUBLY_BACKUP_FILE?.trim();
  if (existing) {
    try {
      const stat = await fs.stat(existing);
      mark(true, "Named backup file exists", `${existing} (${stat.size} bytes)`);
    } catch {
      mark(false, "Named backup file exists", `${existing} was not found`);
    }
  } else {
    console.log("\nNo PUBLY_BACKUP_FILE set — not claiming a backup exists.");
    console.log("Create one with: npm run backup:production");
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
