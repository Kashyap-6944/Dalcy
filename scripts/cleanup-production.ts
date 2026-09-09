/**
 * Safe cleanup of Publy-owned temporary Docker resources.
 *
 *   npm run cleanup:production           # report only
 *   npm run cleanup:production -- --apply
 *
 * Never runs docker system prune. Never removes publy-api/web/postgres/caddy
 * or unrelated images.
 */
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const apply = process.argv.includes("--apply");

const APP_NAME =
  /^publy-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PROTECTED = new Set([
  "publy-api",
  "publy-web",
  "publy-postgres",
  "publy-caddy",
]);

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

async function main() {
  console.log(
    apply
      ? "Publy cleanup (APPLY)\n"
      : "Publy cleanup (dry-run — pass --apply to delete)\n",
  );

  const containers = await run([
    "ps",
    "-a",
    "--filter",
    "name=publy-",
    "--format",
    "{{.Names}}\t{{.Status}}\t{{.Image}}",
  ]);
  const images = await run([
    "images",
    "--format",
    "{{.Repository}}\t{{.ID}}\t{{.CreatedSince}}",
  ]);

  const runningAppNames = new Set(
    containers.stdout
      .split(/\r?\n/)
      .map((line) => line.split("\t"))
      .filter(([name, status]) => name && APP_NAME.test(name) && /up/i.test(status ?? ""))
      .map(([name]) => name),
  );

  const leftoverContainers: string[] = [];
  for (const line of containers.stdout.split(/\r?\n/)) {
    const [name, status] = line.split("\t");
    if (!name || PROTECTED.has(name) || !APP_NAME.test(name)) {
      continue;
    }
    if (/dead|created/i.test(status ?? "")) {
      leftoverContainers.push(name);
    }
  }

  const allAppNames = new Set(
    containers.stdout
      .split(/\r?\n/)
      .map((line) => line.split("\t")[0])
      .filter((name) => name && APP_NAME.test(name)),
  );

  const danglingImages: string[] = [];
  for (const line of images.stdout.split(/\r?\n/)) {
    const [repo] = line.split("\t");
    if (!repo || !APP_NAME.test(repo)) {
      continue;
    }
    if (!allAppNames.has(repo) && !runningAppNames.has(repo)) {
      danglingImages.push(repo);
    }
  }

  console.log("Never-started / dead Publy app containers:");
  if (leftoverContainers.length === 0) {
    console.log("  (none)");
  } else {
    for (const name of leftoverContainers) {
      console.log(`  ${name}`);
    }
  }

  console.log("\nUnused Publy app images:");
  if (danglingImages.length === 0) {
    console.log("  (none)");
  } else {
    for (const name of danglingImages) {
      console.log(`  ${name}`);
    }
  }

  console.log("\nNot touched: running or stopped user apps, publy-api/web/postgres/caddy,");
  console.log("PostgreSQL data, Caddy certificates, or unrelated Docker resources.");
  console.log("Stopped apps keep their containers so restart still works.");

  if (!apply) {
    console.log("\nDry-run only. Re-run with --apply to remove the lists above.");
    return;
  }

  for (const name of leftoverContainers) {
    const removed = await run(["rm", "-f", name]);
    console.log(
      removed.code === 0 ? `Removed container ${name}` : `Failed to remove ${name}: ${removed.stderr.trim()}`,
    );
  }
  for (const name of danglingImages) {
    const removed = await run(["image", "rm", "-f", name]);
    console.log(
      removed.code === 0 ? `Removed image ${name}` : `Failed to remove image ${name}: ${removed.stderr.trim()}`,
    );
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
