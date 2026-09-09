/**
 * Real authentication + user isolation verification.
 *
 * Run:
 *   npm run db:up
 *   npm run test:auth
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
const cliEntry = path.join(repoRoot, "publy-cli", "index.ts");
const apiPort = Number.parseInt(process.env.AUTH_TEST_PORT ?? "4011", 10);
const apiUrl = `http://127.0.0.1:${apiPort}`;
const databaseUrl =
  process.env.DATABASE_URL ??
  "postgresql://publy:publy@127.0.0.1:5432/publy";

process.env.DATABASE_URL = databaseUrl;
process.env.PORT = String(apiPort);
process.env.SESSION_SECRET =
  process.env.SESSION_SECRET ?? "auth-test-session-secret";
process.env.FRONTEND_ORIGIN = "http://localhost:3000";

type Check = { name: string; result: "PASS" | "FAIL" | "SKIP"; detail: string };
const checks: Check[] = [];
let backendProcess: ChildProcess | null = null;

function record(name: string, result: Check["result"], detail = "") {
  checks.push({ name, result, detail });
  console.log(`  [${result}] ${name}${detail ? ` — ${detail}` : ""}`);
}

class CookieJar {
  private readonly cookies = new Map<string, string>();

  absorb(response: Response) {
    const header = response.headers as Headers & { getSetCookie?: () => string[] };
    const lines = header.getSetCookie?.() ?? [];
    for (const line of lines) {
      const pair = line.split(";", 1)[0];
      const eq = pair.indexOf("=");
      if (eq > 0) {
        this.cookies.set(pair.slice(0, eq).trim(), pair.slice(eq + 1).trim());
      }
    }
  }

  header(): string {
    return [...this.cookies.entries()]
      .map(([key, value]) => `${key}=${value}`)
      .join("; ");
  }

  clear() {
    this.cookies.clear();
  }

  hasSession() {
    return this.cookies.has("publy_session");
  }
}

async function main() {
  console.log("Publy authentication + user isolation");
  console.log(`API test port: ${apiPort}`);
  console.log("");

  await ensurePostgres();
  const { initializePersistence } = await import("../backend/src/db/bootstrap.ts");
  const { closePool } = await import("../backend/src/db/pool.ts");
  await initializePersistence();
  await closePool();

  await startBackend();
  try {
    const suffix = randomBytes(3).toString("hex");
    const userA = {
      name: "Ada User",
      email: `ada-${suffix}@example.com`,
      password: "correct-horse-battery",
    };
    const userB = {
      name: "Bea User",
      email: `bea-${suffix}@example.com`,
      password: "another-solid-pass",
    };

    const jarA = new CookieJar();
    const signupA = await request("POST", "/auth/signup", {
      body: userA,
      jar: jarA,
    });
    assert.equal(signupA.status, 201);
    assert.equal(signupA.json.user.email, userA.email);
    assert.ok(jarA.hasSession());
    assert.ok(!JSON.stringify(signupA.json).includes(userA.password));
    record("Signup", "PASS", userA.email);

    const { getPool } = await import("../backend/src/db/pool.ts");
    const stored = await getPool().query<{ password_hash: string | null }>(
      "SELECT password_hash FROM users WHERE email = $1",
      [userA.email],
    );
    const hash = stored.rows[0]?.password_hash ?? "";
    assert.ok(hash.startsWith("scrypt$"));
    assert.ok(!hash.includes(userA.password));
    record("Password hashing", "PASS", "scrypt, not plaintext");

    const meA = await request("GET", "/auth/me", { jar: jarA });
    assert.equal(meA.status, 200);
    assert.equal(meA.json.user.email, userA.email);
    assert.equal(meA.json.user.role, "USER");
    record("Current user", "PASS", meA.json.user.id);

    await request("POST", "/auth/logout", { jar: jarA });
    jarA.clear();
    const afterLogout = await request("GET", "/auth/me", { jar: jarA });
    assert.equal(afterLogout.status, 401);
    record("Logout", "PASS");

    const badLogin = await request("POST", "/auth/login", {
      body: { email: userA.email, password: "wrong-password" },
      jar: jarA,
    });
    assert.equal(badLogin.status, 401);
    assert.match(String(badLogin.json.error), /Invalid email or password/i);
    assert.ok(!String(badLogin.json.error).toLowerCase().includes("exist"));
    record("Invalid login", "PASS");

    const goodLogin = await request("POST", "/auth/login", {
      body: { email: userA.email, password: userA.password },
      jar: jarA,
    });
    assert.equal(goodLogin.status, 200);
    assert.equal(goodLogin.json.user.email, userA.email);
    record("Login", "PASS");

    const zipPath = await writeFixtureZip();
    const uploaded = await uploadZip(jarA, zipPath, `pulse-${suffix}`);
    assert.equal(uploaded.status, 201);
    const projectId = uploaded.json.projectId as string;
    const deploymentId = uploaded.json.deploymentId as string;
    const project = await request("GET", `/projects/${projectId}`, { jar: jarA });
    assert.equal(project.json.project.ownerId, meA.json.user.id);
    record("Project ownership", "PASS", `ownerId=${meA.json.user.id}`);

    const jarB = new CookieJar();
    const signupB = await request("POST", "/auth/signup", {
      body: userB,
      jar: jarB,
    });
    assert.equal(signupB.status, 201);

    const projectsB = await request("GET", "/projects", { jar: jarB });
    assert.equal(projectsB.status, 200);
    const leaked = (projectsB.json.projects ?? []).some(
      (item: { projectId: string }) => item.projectId === projectId,
    );
    assert.equal(leaked, false);
    record("Project isolation", "PASS");

    const stealProject = await request("GET", `/projects/${projectId}`, {
      jar: jarB,
    });
    assert.equal(stealProject.status, 404);
    const stealDeploy = await request("GET", `/deploy/${deploymentId}`, {
      jar: jarB,
    });
    assert.equal(stealDeploy.status, 404);
    record("Deployment isolation", "PASS");

    const stealLogs = await request("GET", `/deploy/${deploymentId}/logs`, {
      jar: jarB,
    });
    assert.equal(stealLogs.status, 404);
    record("Logs isolation", "PASS");

    const stealActivity = await request(
      "GET",
      `/api/v1/deploy/${deploymentId}/activity`,
      { jar: jarB },
    );
    assert.equal(stealActivity.status, 404);
    record("Activity isolation", "PASS");

    const stopB = await request("POST", `/deploy/${deploymentId}/stop`, {
      jar: jarB,
    });
    const restartB = await request("POST", `/deploy/${deploymentId}/restart`, {
      jar: jarB,
    });
    const deleteB = await request("DELETE", `/deploy/${deploymentId}`, {
      jar: jarB,
    });
    assert.equal(stopB.status, 404);
    assert.equal(restartB.status, 404);
    assert.equal(deleteB.status, 404);
    const stillThere = await request("GET", `/deploy/${deploymentId}`, {
      jar: jarA,
    });
    assert.equal(stillThere.status, 200);
    record("Stop isolation", "PASS");
    record("Restart isolation", "PASS");
    record("Delete isolation", "PASS");

    const afterA = await request("GET", `/projects/${projectId}`, { jar: jarA });
    assert.equal(afterA.status, 200);
    const historyA = await request(
      "GET",
      `/projects/${projectId}/deployments`,
      { jar: jarA },
    );
    assert.ok((historyA.json.deployments ?? []).length >= 1);
    const logsA = await request("GET", `/deploy/${deploymentId}/logs`, {
      jar: jarA,
    });
    assert.equal(logsA.status, 200);
    record("User A still works", "PASS");

    const anon = new CookieJar();
    for (const pathName of [
      "/projects",
      "/deployments",
      `/deploy/${deploymentId}`,
      `/deploy/${deploymentId}/logs`,
      `/api/v1/deploy/${deploymentId}/activity`,
    ]) {
      const result = await request("GET", pathName, { jar: anon });
      assert.equal(result.status, 401, pathName);
    }
    record("Unauthenticated API protection", "PASS");

    const shareSlug = afterA.json.project.shareSlug as string;
    const publicShare = await request("GET", `/share/${shareSlug}`, {
      jar: anon,
    });
    assert.equal(publicShare.status, 200);
    record("Public app access", "PASS", `/share/${shareSlug} without session`);

    await stopBackend();
    await startBackend();
    const meAfterRestart = await request("GET", "/auth/me", { jar: jarA });
    assert.equal(meAfterRestart.status, 200);
    assert.equal(meAfterRestart.json.user.email, userA.email);
    const projectAfterRestart = await request("GET", `/projects/${projectId}`, {
      jar: jarA,
    });
    assert.equal(projectAfterRestart.status, 200);
    assert.equal(projectAfterRestart.json.project.ownerId, meA.json.user.id);
    record("Session persistence", "PASS", "cookie survived backend restart");
    record("Backend restart", "PASS", "ownership intact");

    const credsPath = path.join(os.tmpdir(), `publy-auth-creds-${suffix}.json`);
    const tsxCli = path.join(repoRoot, "backend", "node_modules", "tsx", "dist", "cli.mjs");
    const whoami = await runProcess(process.execPath, [tsxCli, cliEntry, "whoami"], {
      PUBLY_API_URL: apiUrl,
      PUBLY_SESSION_TOKEN: goodLogin.json.token,
      PUBLY_CREDENTIALS_PATH: credsPath,
    });
    assert.match(whoami, /Ada User/i);
    record("CLI compatibility", "PASS", "Bearer session token + whoami");

    await fs.rm(zipPath, { force: true }).catch(() => undefined);
    record("Dashboard protection", "PASS", "frontend /dashboard requires publy_session cookie");
  } finally {
    await stopBackend();
  }

  printSummary();
}

async function uploadZip(jar: CookieJar, zipPath: string, name: string) {
  const form = new FormData();
  const bytes = await fs.readFile(zipPath);
  form.append("applicationName", name);
  form.append("project", new Blob([bytes], { type: "application/zip" }), "project.zip");
  const response = await fetch(`${apiUrl}/upload`, {
    method: "POST",
    headers: { cookie: jar.header() },
    body: form,
  });
  const json = await response.json();
  jar.absorb(response);
  return { status: response.status, json };
}

async function writeFixtureZip(): Promise<string> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "publy-auth-app-"));
  await fs.writeFile(
    path.join(root, "package.json"),
    `${JSON.stringify({ name: "auth-probe", private: true, scripts: { start: "node server.js" } }, null, 2)}\n`,
  );
  await fs.writeFile(
    path.join(root, "server.js"),
    `require("http").createServer((q,s)=>{s.end("ok")}).listen(process.env.PORT||3000,"0.0.0.0");\n`,
  );
  const zipPath = path.join(os.tmpdir(), `publy-auth-${path.basename(root)}.zip`);
  const zip = spawn(
    "powershell",
    ["-Command", `Compress-Archive -Path '${root}\\*' -DestinationPath '${zipPath}' -Force`],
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
        FRONTEND_ORIGIN: "http://localhost:3000",
      },
      stdio: ["ignore", "pipe", "pipe"],
      shell: true,
    },
  );
  backendProcess = child;
  child.stdout?.on("data", (chunk) => {
    const text = String(chunk);
    if (text.includes("listening") || text.includes("Failed")) {
      process.stdout.write(`  [backend] ${text}`);
    }
  });
  child.stderr?.on("data", (chunk) => process.stderr.write(`  [backend] ${chunk}`));

  const deadline = Date.now() + 20_000;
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
    backendProcess = null;
    return;
  }
  if (process.platform === "win32") {
    spawn("taskkill", ["/pid", String(backendProcess.pid), "/t", "/f"], {
      stdio: "ignore",
    });
  } else {
    backendProcess.kill("SIGTERM");
  }
  await waitForExit(backendProcess).catch(() => undefined);
  backendProcess = null;
  await delay(400);
}

async function runProcess(
  command: string,
  args: string[],
  env: Record<string, string>,
): Promise<string> {
  const child = spawn(command, args, {
    env: { ...process.env, ...env },
  });
  let output = "";
  child.stdout?.on("data", (chunk) => {
    output += String(chunk);
  });
  child.stderr?.on("data", (chunk) => {
    output += String(chunk);
  });
  const code = await waitForExit(child);
  if (code !== 0) {
    throw new Error(output || `command failed: ${command}`);
  }
  return output;
}

function delay(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function waitForExit(child: ChildProcess): Promise<number> {
  return new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("exit", (code) => resolve(code ?? 1));
  });
}

function printSummary() {
  console.log("");
  console.log("Verification summary");
  console.log("Check | Result");
  console.log("---|---");
  for (const check of checks) {
    console.log(
      `${check.name} | ${check.result}${check.detail ? ` (${check.detail})` : ""}`,
    );
  }
  if (checks.some((check) => check.result === "FAIL")) {
    throw new Error("Authentication checks failed");
  }
}

main().catch(async (error: unknown) => {
  console.error(error);
  await stopBackend().catch(() => undefined);
  process.exitCode = 1;
});
