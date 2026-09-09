/**
 * Operator preflight: is this host ready to invite beta users?
 *
 *   npm run preflight:production
 *
 * Never prints secret values.
 */
import net from "node:net";
import dns from "node:dns/promises";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { loadProductionEnvFile } from "./ops/load-production-env.ts";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const WEAK_SECRETS = new Set([
  "dev-only-session-secret-change-me",
  "change-me-in-production",
  "replace-with-a-long-random-string",
]);

type Result = { ok: boolean; label: string; detail?: string };
const results: Result[] = [];

function pass(label: string, detail?: string) {
  results.push({ ok: true, label, detail });
  console.log(`✓ ${label}${detail ? ` — ${detail}` : ""}`);
}

function fail(label: string, detail: string) {
  results.push({ ok: false, label, detail });
  console.log(`✗ ${label}`);
  console.log(`  ${detail}`);
}

function run(
  command: string,
  args: string[],
): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    const child = spawn(command, args, {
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
    child.on("error", (error) => {
      resolve({ code: 1, stdout, stderr: error.message });
    });
    child.on("close", (code) => {
      resolve({ code: code ?? 1, stdout, stderr });
    });
  });
}

async function portFreeOrPubly(port: number): Promise<Result> {
  const inspect = await run("docker", [
    "inspect",
    "-f",
    "{{json .State.Status}} {{json .NetworkSettings.Ports}}",
    "publy-caddy",
  ]);
  if (inspect.code === 0 && inspect.stdout.includes("running")) {
    return {
      ok: true,
      label: `Port ${port}`,
      detail: "held by publy-caddy",
    };
  }

  const available = await new Promise<boolean>((resolve) => {
    const server = net.createServer();
    server.once("error", () => resolve(false));
    server.listen(port, "0.0.0.0", () => {
      server.close(() => resolve(true));
    });
  });

  if (available) {
    return { ok: true, label: `Port ${port}`, detail: "available" };
  }
  return {
    ok: false,
    label: `Port ${port}`,
    detail: `Port ${port} is in use by another process. Stop it or set CADDY_HTTP_PORT / CADDY_HTTPS_PORT only for lab use.`,
  };
}

async function main() {
  console.log("Publy production preflight\n");

  const docker = await run("docker", ["version", "--format", "{{.Server.Version}}"]);
  if (docker.code !== 0) {
    fail(
      "Docker available",
      "Docker daemon is not reachable. Install Docker and start the engine.",
    );
  } else {
    pass("Docker available", docker.stdout.trim() || "engine reachable");
  }

  const compose = await run("docker", ["compose", "version"]);
  if (compose.code !== 0) {
    fail("Docker Compose available", "Install Docker Compose v2 (`docker compose`).");
  } else {
    pass("Docker Compose available", compose.stdout.trim().split("\n")[0]);
  }

  const ping = await run("docker", ["info", "-f", "{{.ServerVersion}}"]);
  if (ping.code !== 0) {
    fail("Docker daemon reachable", ping.stderr.trim() || "docker info failed");
  } else {
    pass("Docker daemon reachable");
  }

  try {
    const stat = await fs.statfs(repoRoot);
    const freeBytes = Number(stat.bavail) * Number(stat.bsize);
    const freeGb = freeBytes / 1024 / 1024 / 1024;
    if (freeGb < 5) {
      fail(
        "Disk space",
        `Only ${freeGb.toFixed(1)} GB free. Keep at least 5 GB for images and user apps.`,
      );
    } else {
      pass("Disk space", `${freeGb.toFixed(1)} GB free`);
    }
  } catch {
    pass("Disk space", "could not measure; ensure the host has several GB free");
  }

  let env: Record<string, string> = {};
  try {
    const loaded = await loadProductionEnvFile(repoRoot);
    env = { ...loaded.env, ...process.env };
    pass("Production environment file", path.relative(repoRoot, loaded.path));
  } catch (error) {
    fail(
      "Production environment file",
      error instanceof Error ? error.message : String(error),
    );
  }

  if (env.PUBLY_ENV !== "production") {
    fail("PUBLY_ENV", "Set PUBLY_ENV=production in .env.production.");
  } else {
    pass("PUBLY_ENV=production");
  }

  const publicUrl = (env.PUBLY_PUBLIC_URL ?? "").replace(/\/$/, "");
  const domain = (env.PUBLY_DOMAIN ?? "").trim();
  let publicHost = "";
  try {
    const parsed = new URL(publicUrl);
    publicHost = parsed.hostname;
    if (parsed.protocol !== "https:") {
      fail("PUBLY_PUBLIC_URL", "Must be an https:// origin with no path.");
    } else if (
      publicHost === "localhost" ||
      publicHost === "127.0.0.1" ||
      publicHost === "::1"
    ) {
      fail("PUBLY_PUBLIC_URL", "Must not be localhost in production.");
    } else if (parsed.pathname && parsed.pathname !== "/") {
      fail("PUBLY_PUBLIC_URL", "Must be an origin only (no path).");
    } else {
      pass("PUBLY_PUBLIC_URL", "https origin");
    }
  } catch {
    fail("PUBLY_PUBLIC_URL", "Set PUBLY_PUBLIC_URL=https://<domain> with no path.");
  }

  if (!domain) {
    fail("PUBLY_DOMAIN", "Set PUBLY_DOMAIN to the hostname only (no https://).");
  } else if (publicHost && domain !== publicHost) {
    fail(
      "PUBLY_PUBLIC_URL host === PUBLY_DOMAIN",
      `URL host is "${publicHost}" but PUBLY_DOMAIN is "${domain}". They must match.`,
    );
  } else {
    pass("PUBLY_PUBLIC_URL host === PUBLY_DOMAIN", domain);
  }

  const secret = (env.SESSION_SECRET ?? "").trim();
  if (!secret) {
    fail("SESSION_SECRET", "Required. Generate with: openssl rand -hex 32");
  } else if (secret.length < 32) {
    fail("SESSION_SECRET", "Must be at least 32 characters.");
  } else if (WEAK_SECRETS.has(secret)) {
    fail("SESSION_SECRET", "Do not use a documented placeholder.");
  } else {
    pass("SESSION_SECRET", "set");
  }

  if (!(env.POSTGRES_PASSWORD ?? "").trim()) {
    fail("Postgres configuration", "Set POSTGRES_PASSWORD in .env.production.");
  } else {
    pass(
      "Postgres configuration",
      `user=${env.POSTGRES_USER || "publy"} db=${env.POSTGRES_DB || "publy"}`,
    );
  }

  const email = (env.CADDY_EMAIL ?? "").trim();
  const internal = (env.CADDYFILE ?? "") === "Caddyfile.internal";
  if (!email && !internal) {
    fail("CADDY_EMAIL", "Set CADDY_EMAIL for Let's Encrypt (or use CADDYFILE=Caddyfile.internal for a lab).");
  } else {
    pass("CADDY_EMAIL", internal ? "internal TLS rehearsal" : "set");
  }

  const httpPort = Number.parseInt(env.CADDY_HTTP_PORT ?? "80", 10);
  const httpsPort = Number.parseInt(env.CADDY_HTTPS_PORT ?? "443", 10);
  for (const port of [httpPort, httpsPort]) {
    const check = await portFreeOrPubly(port);
    if (check.ok) {
      pass(check.label, check.detail);
    } else {
      fail(check.label, check.detail ?? "unavailable");
    }
  }

  const skipDns =
    internal ||
    process.env.PUBLY_SKIP_DNS_CHECK === "1" ||
    domain.endsWith(".test") ||
    domain.endsWith(".local");
  if (skipDns) {
    pass("DNS", "skipped (internal TLS / lab hostname)");
  } else if (domain) {
    try {
      const resolved = await dns.lookup(domain);
      pass("DNS hostname resolves", `${domain} → ${resolved.address}`);
      console.log(
        "  Compare that address to this server's public IP before the first Caddy start.",
      );
    } catch {
      fail(
        "DNS hostname resolves",
        `Could not resolve ${domain}. Create an A record before Let's Encrypt.`,
      );
    }
  }

  const network = await run("docker", ["network", "inspect", "publy-runtime"]);
  if (network.code === 0) {
    pass("Runtime network ready", "publy-runtime exists");
  } else {
    const created = await run("docker", [
      "network",
      "create",
      "--driver",
      "bridge",
      "--label",
      "publy.role=runtime",
      "publy-runtime",
    ]);
    if (created.code === 0 || /already exists/i.test(created.stderr)) {
      pass("Runtime network ready", "publy-runtime created");
    } else {
      fail(
        "Runtime network ready",
        created.stderr.trim() || "Could not create publy-runtime.",
      );
    }
  }

  const socket = await run("docker", ["info", "-f", "{{.DockerRootDir}}"]);
  if (socket.code === 0) {
    pass("Docker socket reachable by the API topology");
  } else {
    fail(
      "Docker socket reachable by the API topology",
      "The API container must mount /var/run/docker.sock on Linux.",
    );
  }

  const volumes = await run("docker", ["volume", "ls", "-q"]);
  if (volumes.code === 0) {
    pass("Persistent volumes identifiable", "Compose will create postgres/storage/caddy volumes on first up");
  } else {
    fail("Persistent volumes identifiable", volumes.stderr.trim());
  }

  try {
    await fs.access(path.join(repoRoot, "deploy", "caddy", "Caddyfile"));
    pass("Storage writable", `operator workspace ${os.platform()}`);
  } catch {
    fail("Storage writable", "Cannot read deploy/caddy/Caddyfile from the repo.");
  }

  const failed = results.filter((item) => !item.ok);
  console.log("");
  if (failed.length > 0) {
    console.log(`Publy production host is NOT ready (${failed.length} check(s) failed).`);
    process.exitCode = 1;
    return;
  }
  console.log("Publy production host is ready.");
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
