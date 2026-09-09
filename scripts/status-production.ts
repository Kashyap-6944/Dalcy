/**
 * Compact production status from health endpoints + Docker inspect.
 *
 *   npm run status:production
 */
import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import http from "node:http";
import https from "node:https";
import path from "node:path";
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

async function inspectState(name: string): Promise<{ running: boolean; health: string }> {
  const result = await run([
    "inspect",
    "-f",
    "{{.State.Status}} {{if .State.Health}}{{.State.Health.Status}}{{end}}",
    name,
  ]);
  if (result.code !== 0) {
    return { running: false, health: "missing" };
  }
  const [status, health] = result.stdout.trim().split(/\s+/);
  return {
    running: status === "running",
    health: health || status,
  };
}

function requestJson(
  url: string,
): Promise<{ status: number; body: string }> {
  const parsed = new URL(url);
  const lib = parsed.protocol === "https:" ? https : http;
  return new Promise((resolve, reject) => {
    const req = lib.request(
      {
        hostname: parsed.hostname === "localhost" ? "127.0.0.1" : parsed.hostname,
        port: parsed.port || (parsed.protocol === "https:" ? 443 : 80),
        path: `${parsed.pathname}${parsed.search}`,
        method: "GET",
        rejectUnauthorized: false,
        headers: { Host: parsed.hostname, "accept-encoding": "identity" },
        servername: parsed.hostname,
        timeout: 5000,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk) => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
        res.on("end", () =>
          resolve({
            status: res.statusCode ?? 0,
            body: Buffer.concat(chunks).toString("utf8"),
          }),
        );
      },
    );
    req.on("error", reject);
    req.on("timeout", () => {
      req.destroy();
      reject(new Error("timeout"));
    });
    req.end();
  });
}

function mark(ok: boolean, label: string) {
  console.log(`${ok ? "✓" : "✗"} ${label}`);
}

async function main() {
  let publicUrl = "https://localhost";
  try {
    const loaded = await loadProductionEnvFile(repoRoot);
    publicUrl = (loaded.env.PUBLY_PUBLIC_URL || publicUrl).replace(/\/$/, "");
  } catch {
    // Status can still inspect Docker without the env file.
  }

  console.log("PUBLY PRODUCTION STATUS\n");

  const web = await inspectState("publy-web");
  console.log("Web");
  mark(web.running, web.running ? "Running" : "Not running");
  let webHealthy = false;
  try {
    const health = await requestJson(`${publicUrl}/health`);
    webHealthy = health.status === 200 && health.body.includes("Publy Web");
  } catch {
    webHealthy = false;
  }
  mark(webHealthy, webHealthy ? "Healthy" : "HTTP /health failed");

  const api = await inspectState("publy-api");
  console.log("\nAPI");
  mark(api.running, api.running ? "Running" : "Not running");
  let apiReady = false;
  try {
    const ready = await requestJson(`${publicUrl}/api/publy/ready`);
    apiReady = ready.status === 200 && ready.body.includes('"database":"up"');
  } catch {
    apiReady = false;
  }
  mark(apiReady, apiReady ? "Ready" : "HTTP /ready failed");

  const postgres = await inspectState("publy-postgres");
  console.log("\nPostgreSQL");
  mark(
    postgres.running && postgres.health === "healthy",
    postgres.running ? (postgres.health === "healthy" ? "Healthy" : postgres.health) : "Not running",
  );

  const caddy = await inspectState("publy-caddy");
  console.log("\nCaddy");
  mark(caddy.running, caddy.running ? "Running" : "Not running");
  let httpsActive = false;
  try {
    const edge = await requestJson(`${publicUrl}/health`);
    httpsActive = publicUrl.startsWith("https://") && edge.status === 200;
  } catch {
    httpsActive = false;
  }
  mark(httpsActive, httpsActive ? "HTTPS active" : "HTTPS not reachable");

  const ps = await run([
    "ps",
    "-a",
    "--filter",
    "name=publy-",
    "--format",
    "{{.Names}}\t{{.Status}}",
  ]);
  const appLines = ps.stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => /^publy-[0-9a-f-]{36}\t/i.test(line));
  const runningApps = appLines.filter((line) => /\tup/i.test(line)).length;
  const stoppedApps = appLines.length - runningApps;

  const failedApps = appLines.filter((line) => /dead|exited \(\s*[1-9]/i.test(line)).length;

  console.log("\nRuntime");
  console.log(`Running applications: ${runningApps}`);
  console.log(`Stopped applications: ${stoppedApps}`);
  console.log(`Failed deployments: ${failedApps}`);

  const df = await run(["system", "df"]);
  console.log("\nStorage");
  if (df.code === 0) {
    const lines = df.stdout
      .trim()
      .split(/\r?\n/)
      .filter((line) => /^(Images|Containers|Local Volumes|Build Cache)\b/i.test(line));
    if (lines.length > 0) {
      for (const line of lines) {
        console.log(line);
      }
    } else {
      console.log(df.stdout.trim().split(/\r?\n/).slice(0, 5).join("\n"));
    }
  } else {
    console.log("Docker disk usage unavailable");
  }

  console.log("\nDatabase");
  console.log(apiReady ? "Reachable" : "Unreachable from the public origin");

  console.log("\nPublic URL");
  console.log(publicUrl);

  if (!web.running || !api.running || !caddy.running || !apiReady) {
    process.exitCode = 1;
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
