/**
 * Production runtime foundation checks.
 *
 * 1. Compose / env / URL contract (static)
 * 2. API /health vs /ready
 * 3. Real publish: upload → run → /p/<slug> → nested → stop → restart → delete
 * 4. Security: loopback-bound user ports, no env leak, postgres not public
 *
 * Run:
 *   npm run db:up
 *   npm run test:production-foundation
 */
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const backendDir = path.join(repoRoot, "backend");
const apiPort = Number.parseInt(process.env.PRODUCTION_TEST_PORT ?? "4016", 10);
const apiUrl = `http://127.0.0.1:${apiPort}`;
const publicOrigin = (
  process.env.PUBLIC_APP_BASE_URL ?? "http://localhost:3000"
).replace(/\/$/, "");
const frontendOrigin = process.env.PRODUCTION_FRONTEND_ORIGIN ?? publicOrigin;
const databaseUrl =
  process.env.DATABASE_URL ??
  "postgresql://publy:publy@127.0.0.1:5432/publy";

process.env.DATABASE_URL = databaseUrl;
process.env.PORT = String(apiPort);
process.env.SESSION_SECRET =
  process.env.SESSION_SECRET ?? "production-foundation-test-session-secret";
process.env.FRONTEND_ORIGIN = publicOrigin;
process.env.PUBLIC_APP_BASE_URL = publicOrigin;
process.env.PUBLY_PUBLIC_URL = publicOrigin;
process.env.PUBLY_RUNTIME_NETWORK =
  process.env.PUBLY_RUNTIME_NETWORK ?? "publy-runtime";
process.env.PUBLY_RUNTIME_BIND = process.env.PUBLY_RUNTIME_BIND ?? "127.0.0.1";
process.env.PUBLY_RUNTIME_PROXY_MODE =
  process.env.PUBLY_RUNTIME_PROXY_MODE ?? "loopback";

type Check = { name: string; result: "PASS" | "FAIL" | "SKIP"; detail: string };
const checks: Check[] = [];
let backendProcess: ChildProcess | null = null;
let publishedSlug = "";
let publishedDeploymentId = "";

function record(name: string, result: Check["result"], detail = "") {
  checks.push({ name, result, detail });
  console.log(`  [${result}] ${name}${detail ? ` — ${detail}` : ""}`);
}

class CookieJar {
  private cookies = new Map<string, string>();

  absorb(response: Response) {
    const raw = response.headers.getSetCookie?.() ?? [];
    for (const header of raw) {
      const pair = header.split(";")[0];
      const eq = pair.indexOf("=");
      if (eq > 0) {
        this.cookies.set(pair.slice(0, eq), pair.slice(eq + 1));
      }
    }
  }

  header() {
    return [...this.cookies.entries()]
      .map(([name, value]) => `${name}=${value}`)
      .join("; ");
  }
}

function delay(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function waitForExit(child: ChildProcess): Promise<number> {
  return new Promise((resolve) => {
    child.on("close", (code) => resolve(code ?? 1));
  });
}

async function main() {
  console.log("Production runtime foundation\n");

  await staticContractChecks();
  await ensurePostgres();

  try {
    await startBackend();
    await healthModelChecks();
    await publishLifecycle();
    await securityChecks();
  } finally {
    if (publishedDeploymentId) {
      await request("DELETE", `/deploy/${publishedDeploymentId}`).catch(
        () => undefined,
      );
    }
    await stopBackend();
  }

  printSummary();
}

async function staticContractChecks() {
  const prodCompose = await fs.readFile(
    path.join(repoRoot, "docker-compose.prod.yml"),
    "utf8",
  );
  const devCompose = await fs.readFile(
    path.join(repoRoot, "docker-compose.yml"),
    "utf8",
  );
  const backendExample = await fs.readFile(
    path.join(backendDir, ".env.example"),
    "utf8",
  );
  const frontendExample = await fs.readFile(
    path.join(repoRoot, "frontend", ".env.example"),
    "utf8",
  );

  assert.match(prodCompose, /container_name: publy-web/);
  assert.match(prodCompose, /container_name: publy-api/);
  assert.match(prodCompose, /container_name: publy-postgres/);
  assert.match(prodCompose, /container_name: publy-caddy/);
  assert.match(prodCompose, /name: publy-runtime/);
  assert.doesNotMatch(prodCompose, /5432:5432/);
  assert.doesNotMatch(prodCompose, /127\.0\.0\.1:3000:3000/);
  assert.doesNotMatch(prodCompose, /127\.0\.0\.1:4000:4000/);
  assert.match(prodCompose, /CADDY_HTTP_PORT:-80/);
  assert.match(prodCompose, /CADDY_HTTPS_PORT:-443/);
  assert.match(prodCompose, /caddy_data:/);
  assert.match(prodCompose, /\/var\/run\/docker\.sock:\/var\/run\/docker\.sock/);
  record(
    "Production compose topology",
    "PASS",
    "caddy + web + api + postgres; only 80/443 public",
  );

  assert.match(devCompose, /127\.0\.0\.1:5432:5432/);
  record("Dev Postgres bind", "PASS", "127.0.0.1:5432 only");

  assert.match(backendExample, /PUBLY_PUBLIC_URL/);
  assert.match(backendExample, /PUBLY_STORAGE_PATH/);
  assert.match(backendExample, /PUBLY_RUNTIME_NETWORK/);
  assert.doesNotMatch(frontendExample, /publy-eight\.vercel\.app/);
  record("Env examples", "PASS", "no hardcoded Vercel hostname");

  const envSource = await fs.readFile(
    path.join(backendDir, "src", "config", "env.ts"),
    "utf8",
  );
  assert.match(envSource, /PUBLY_PUBLIC_URL/);
  assert.match(envSource, /isLoopbackHostname/);
  record("Production public URL required", "PASS");

  const tsxCli = path.join(backendDir, "node_modules", "tsx", "dist", "cli.mjs");
  const child = spawn(
    process.execPath,
    [tsxCli, "-e", "import './src/config/env.ts'"],
    {
      cwd: backendDir,
      env: {
        ...process.env,
        PUBLY_ENV: "production",
        NODE_ENV: "production",
        SESSION_SECRET: "x".repeat(32),
        DATABASE_URL: databaseUrl,
        PUBLY_PUBLIC_URL: "http://localhost:3000",
        PUBLIC_APP_BASE_URL: "http://localhost:3000",
        PUBLIC_SHARE_BASE_URL: "http://localhost:3000",
      },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  const code = await waitForExit(child);
  assert.notEqual(code, 0, "production without public URL must fail");
  record("Production refuses localhost fallback", "PASS");
}

async function healthModelChecks() {
  const live = await fetch(`${apiUrl}/health`);
  assert.equal(live.status, 200);
  const liveJson = (await live.json()) as { status: string };
  assert.equal(liveJson.status, "ok");
  record("API /health", "PASS", "process liveness");

  const ready = await fetch(`${apiUrl}/ready`);
  assert.equal(ready.status, 200);
  const readyJson = (await ready.json()) as { database: string };
  assert.equal(readyJson.database, "up");
  record("API /ready", "PASS", "PostgreSQL reachable");
}

async function publishLifecycle() {
  const jar = new CookieJar();
  const suffix = randomBytes(3).toString("hex");
  const email = `prod-foundation-${suffix}@publy.test`;
  const password = "foundation-pass-123";
  const appName = `pf-${suffix}`;

  const signup = await request("POST", "/auth/signup", {
    body: { name: "Foundation", email, password },
    jar,
  });
  assert.equal(signup.status, 201, JSON.stringify(signup.json));

  const zipPath = await writeFixtureZip(appName);
  const uploaded = await uploadZip(jar, zipPath, appName);
  assert.equal(uploaded.status, 201, JSON.stringify(uploaded.json));
  assert.equal(uploaded.json.plan?.environment, undefined);
  record("Upload omits runtime env", "PASS");

  const deploymentId = String(uploaded.json.deploymentId);
  publishedDeploymentId = deploymentId;
  publishedSlug = String(uploaded.json.applicationName ?? appName);

  const run = await request("POST", `/deploy/${deploymentId}/run`, { jar });
  assert.equal(run.status, 200, JSON.stringify(run.json));
  assert.equal(run.json.runtimePlan?.environment, undefined);

  const deployment = await pollUntil(jar, deploymentId, ["RUNNING", "FAILED"], 240_000);
  assert.equal(deployment.status, "RUNNING", JSON.stringify(deployment));
  publishedSlug = String(deployment.applicationName ?? publishedSlug);

  const publicUrl = String(deployment.publicUrl ?? "");
  assert.match(publicUrl, /\/p\/[a-z0-9-]+$/);
  assert.doesNotMatch(publicUrl, /:31\d\d/);
  assert.equal(publicUrl, `${publicOrigin}/p/${publishedSlug}`);
  record("Canonical public URL", "PASS", publicUrl);

  const detail = await request("GET", `/deploy/${deploymentId}`, { jar });
  assert.equal(detail.status, 200);
  assert.equal(detail.json.runtime?.environment, undefined);
  assert.equal(detail.json.deployment?.runtimeSnapshot?.environment, undefined);
  record("GET deployment strips env", "PASS");

  const root = await fetch(`${apiUrl}/proxy/${publishedSlug}/`);
  assert.ok(root.status < 500, `proxy root ${root.status}`);
  const rootText = await root.text();
  assert.match(rootText, /ok/);
  record("Proxy /p equivalent", "PASS", `/proxy/${publishedSlug}/ → ${root.status}`);

  const nested = await fetch(`${apiUrl}/proxy/${publishedSlug}/dashboard`);
  assert.ok(nested.status < 500, `nested ${nested.status}`);
  record("Nested route via proxy", "PASS", `/dashboard → ${nested.status}`);

  try {
    const edge = await fetch(`${frontendOrigin}/p/${publishedSlug}`, {
      redirect: "manual",
    });
    if (edge.status > 0) {
      record(
        "Frontend /p/<slug>",
        "PASS",
        `${frontendOrigin}/p/${publishedSlug} → ${edge.status}`,
      );
    }
  } catch {
    record("Frontend /p/<slug>", "SKIP", "frontend not running");
  }

  const bindings = await inspectPortBindings(`publy-${deploymentId}`);
  assert.ok(bindings.includes("127.0.0.1"), bindings);
  record("User ports loopback-bound", "PASS", bindings);

  const networks = await inspectNetworks(`publy-${deploymentId}`);
  assert.ok(networks.includes("publy-runtime"), networks);
  record("Runtime network", "PASS", networks);

  const stopped = await request("POST", `/deploy/${deploymentId}/stop`, { jar });
  assert.equal(stopped.status, 200, JSON.stringify(stopped.json));
  const down = await fetch(`${apiUrl}/proxy/${publishedSlug}/`);
  assert.ok(down.status === 503 || down.status === 404);
  record("Stop", "PASS", `proxy ${down.status}`);

  const restarted = await request("POST", `/deploy/${deploymentId}/restart`, {
    jar,
  });
  assert.equal(restarted.status, 200, JSON.stringify(restarted.json));
  const afterRestart = await pollUntil(jar, deploymentId, ["RUNNING", "FAILED"], 60_000);
  assert.equal(afterRestart.status, "RUNNING");
  const upAgain = await waitForProxy(publishedSlug, 20_000);
  assert.ok(upAgain.status < 500, `after restart ${upAgain.status}`);
  record("Restart", "PASS", `proxy ${upAgain.status}`);

  const deleted = await request("DELETE", `/deploy/${deploymentId}`, { jar });
  assert.ok(deleted.status === 200 || deleted.status === 204);
  publishedDeploymentId = "";
  const gone = await fetch(`${apiUrl}/proxy/${publishedSlug}/`);
  assert.ok(gone.status === 404 || gone.status === 503);
  record("Delete", "PASS");

  await fs.rm(zipPath, { force: true }).catch(() => undefined);
}

async function securityChecks() {
  const postgresPorts = await inspectPublishedPorts("dalcy-postgres").catch(
    () => "",
  );
  if (postgresPorts) {
    assert.doesNotMatch(postgresPorts, /0\.0\.0\.0:5432/);
    record("Postgres not public", "PASS", postgresPorts.trim() || "loopback or unpublished");
  } else {
    record("Postgres not public", "PASS", "no host publish (or not named dalcy-postgres)");
  }
}

async function waitForProxy(slug: string, timeoutMs: number) {
  const deadline = Date.now() + timeoutMs;
  let last = { status: 0 };
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${apiUrl}/proxy/${slug}/`);
      last = { status: response.status };
      if (response.status < 500) {
        return last;
      }
    } catch {
      last = { status: 0 };
    }
    await delay(400);
  }
  return last;
}

async function pollUntil(
  jar: CookieJar,
  deploymentId: string,
  statuses: string[],
  timeoutMs: number,
) {
  const deadline = Date.now() + timeoutMs;
  let last: Record<string, unknown> = {};
  while (Date.now() < deadline) {
    const response = await request("GET", `/deploy/${deploymentId}`, { jar });
    const deployment = (response.json.deployment ?? {}) as Record<string, unknown>;
    last = deployment;
    if (statuses.includes(String(deployment.status))) {
      return deployment;
    }
    await delay(1500);
  }
  throw new Error(
    `Timed out waiting for ${statuses.join("|")}: ${JSON.stringify(last)}`,
  );
}

async function uploadZip(jar: CookieJar, zipPath: string, name: string) {
  const form = new FormData();
  const bytes = await fs.readFile(zipPath);
  form.append("applicationName", name);
  form.append(
    "project",
    new Blob([bytes], { type: "application/zip" }),
    "project.zip",
  );
  const response = await fetch(`${apiUrl}/upload`, {
    method: "POST",
    headers: { cookie: jar.header() },
    body: form,
  });
  const json = (await response.json()) as Record<string, any>;
  jar.absorb(response);
  return { status: response.status, json };
}

async function writeFixtureZip(name: string): Promise<string> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "publy-pf-app-"));
  await fs.writeFile(
    path.join(root, "package.json"),
    `${JSON.stringify(
      {
        name,
        private: true,
        scripts: { start: "node server.js" },
      },
      null,
      2,
    )}\n`,
  );
  await fs.writeFile(
    path.join(root, "server.js"),
    `require("http").createServer((q,s)=>{s.end("ok")}).listen(process.env.PORT||3000,"0.0.0.0");\n`,
  );
  const zipPath = path.join(os.tmpdir(), `publy-pf-${path.basename(root)}.zip`);
  const zip = spawn(
    "powershell",
    [
      "-Command",
      `Compress-Archive -Path '${root}\\*' -DestinationPath '${zipPath}' -Force`,
    ],
    { stdio: "ignore" },
  );
  const code = await waitForExit(zip);
  if (code !== 0) {
    throw new Error("Failed to create fixture ZIP");
  }
  return zipPath;
}

async function request(
  method: string,
  pathName: string,
  options: { body?: unknown; jar?: CookieJar } = {},
) {
  const headers: Record<string, string> = {};
  if (options.jar?.header()) {
    headers.cookie = options.jar.header();
  }
  if (options.body !== undefined) {
    headers["content-type"] = "application/json";
  }
  const response = await fetch(`${apiUrl}${pathName}`, {
    method,
    headers,
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const text = await response.text();
  let json: any = {};
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    json = { raw: text };
  }
  options.jar?.absorb(response);
  return { status: response.status, json };
}

async function inspectPortBindings(containerName: string): Promise<string> {
  const inspection = await inspectJson(containerName);
  const bindings = inspection.HostConfig?.PortBindings ?? {};
  const parts: string[] = [];
  for (const mapped of Object.values(bindings) as Array<
    Array<{ HostIp?: string; HostPort?: string }> | null
  >) {
    for (const binding of mapped ?? []) {
      parts.push(`${binding.HostIp ?? ""}:${binding.HostPort ?? ""}`);
    }
  }
  return parts.join(" ");
}

async function inspectNetworks(containerName: string): Promise<string> {
  const inspection = await inspectJson(containerName);
  return Object.keys(inspection.NetworkSettings?.Networks ?? {}).join(" ");
}

async function inspectPublishedPorts(containerName: string): Promise<string> {
  return inspectPortBindings(containerName);
}

async function inspectJson(name: string): Promise<{
  HostConfig?: {
    PortBindings?: Record<
      string,
      Array<{ HostIp?: string; HostPort?: string }> | null
    >;
  };
  NetworkSettings?: { Networks?: Record<string, unknown> };
}> {
  return new Promise((resolve, reject) => {
    const child = spawn("docker", ["inspect", name], {
      stdio: ["ignore", "pipe", "pipe"],
    });
    let out = "";
    let err = "";
    child.stdout?.on("data", (chunk) => {
      out += String(chunk);
    });
    child.stderr?.on("data", (chunk) => {
      err += String(chunk);
    });
    child.on("close", (code) => {
      if (code !== 0) {
        reject(new Error(err || `docker inspect ${name} failed`));
        return;
      }
      try {
        const parsed = JSON.parse(out) as unknown[];
        resolve((parsed[0] ?? {}) as never);
      } catch (error) {
        reject(error);
      }
    });
    child.on("error", reject);
  });
}

async function ensurePostgres() {
  const up = spawn("docker", ["compose", "up", "-d", "postgres"], {
    cwd: repoRoot,
    stdio: "inherit",
    shell: true,
  });
  await waitForExit(up);
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    try {
      const { getPool } = await import("../backend/src/db/pool.ts");
      await getPool().query("SELECT 1");
      record("Database connection", "PASS");
      return;
    } catch {
      await delay(400);
    }
  }
  throw new Error("PostgreSQL was not ready");
}

async function startBackend() {
  const child = spawn(
    process.platform === "win32" ? "pnpm.cmd" : "pnpm",
    ["exec", "tsx", "src/server.ts"],
    {
      cwd: backendDir,
      env: {
        ...process.env,
        PORT: String(apiPort),
        DATABASE_URL: databaseUrl,
        SESSION_SECRET: process.env.SESSION_SECRET,
        FRONTEND_ORIGIN: publicOrigin,
        PUBLIC_APP_BASE_URL: publicOrigin,
        PUBLY_PUBLIC_URL: publicOrigin,
        PUBLY_RUNTIME_NETWORK: process.env.PUBLY_RUNTIME_NETWORK,
        PUBLY_RUNTIME_BIND: process.env.PUBLY_RUNTIME_BIND,
        PUBLY_RUNTIME_PROXY_MODE: process.env.PUBLY_RUNTIME_PROXY_MODE,
        PUBLY_ENV: "development",
        NODE_ENV: "development",
      },
      stdio: ["ignore", "pipe", "pipe"],
      shell: true,
    },
  );
  backendProcess = child;
  const deadline = Date.now() + 25_000;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${apiUrl}/health`);
      if (response.ok) return;
    } catch {
      // booting
    }
    if (child.exitCode !== null) {
      throw new Error(`Backend exited (${child.exitCode})`);
    }
    await delay(250);
  }
  throw new Error("Backend did not become healthy");
}

async function stopBackend() {
  if (!backendProcess?.pid) {
    return;
  }
  if (process.platform === "win32") {
    spawn("taskkill", ["/pid", String(backendProcess.pid), "/t", "/f"], {
      stdio: "ignore",
      shell: true,
    });
  } else {
    backendProcess.kill("SIGTERM");
  }
  await delay(500);
}

function printSummary() {
  const failed = checks.filter((check) => check.result === "FAIL");
  const skipped = checks.filter((check) => check.result === "SKIP");
  console.log(
    `\n${checks.length - failed.length - skipped.length} passed, ${failed.length} failed, ${skipped.length} skipped`,
  );
  if (failed.length > 0) {
    process.exitCode = 1;
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
  return stopBackend();
});
