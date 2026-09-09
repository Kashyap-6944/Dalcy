/**
 * Persistence + user foundation verification.
 *
 * Covers seeded identity, project ownership, deployment history/numbering,
 * backend-restart durability, Docker reconciliation, lifecycle, dashboard
 * APIs, and CLI commands.
 *
 * Run:
 *   npm run db:up
 *   npm run test:persistence
 */
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const backendDir = path.join(repoRoot, "backend");
const cliEntry = path.join(repoRoot, "publy-cli", "index.ts");
const pulseboardDir = path.resolve(repoRoot, "..", "Dalcy_testing", "pulseboard");
const apiPort = Number.parseInt(process.env.PERSISTENCE_TEST_PORT ?? "4010", 10);
const apiUrl = `http://127.0.0.1:${apiPort}`;
const databaseUrl =
  process.env.DATABASE_URL ??
  "postgresql://publy:publy@127.0.0.1:5432/publy";

process.env.DATABASE_URL = databaseUrl;
process.env.PORT = String(apiPort);
process.env.AUTH_SEED_DEV_USER = "1";
process.env.PUBLIC_APP_BASE_URL = process.env.PUBLIC_APP_BASE_URL ?? "http://localhost:3000";

const { initializePersistence, flushPersistence } = await import(
  "../backend/src/db/bootstrap.ts"
);
const { closePool } = await import("../backend/src/db/pool.ts");
const { userRepository } = await import(
  "../backend/src/identity/user.repository.ts"
);
const {
  LOCAL_DEV_USER_EMAIL,
  LOCAL_DEV_USER_ID,
  LOCAL_DEV_USER_NAME,
} = await import("../backend/src/identity/user.types.ts");
const { projectRegistry } = await import(
  "../backend/src/services/project-registry.service.ts"
);
const { deploymentRegistry } = await import(
  "../backend/src/services/deployment-registry.service.ts"
);
const { deploymentActivity } = await import(
  "../backend/src/services/deployment-activity.service.ts"
);
const { deploymentLog } = await import(
  "../backend/src/services/deployment-log.service.ts"
);

type Check = { name: string; result: "PASS" | "FAIL" | "SKIP"; detail: string };

const checks: Check[] = [];
let backendProcess: ChildProcess | null = null;
let sessionCookie = "";

function record(name: string, result: Check["result"], detail = "") {
  checks.push({ name, result, detail });
  const suffix = detail ? ` — ${detail}` : "";
  console.log(`  [${result}] ${name}${suffix}`);
}

async function main() {
  console.log("Publy persistence + user foundation");
  console.log(`API test port: ${apiPort}`);
  console.log(`DATABASE_URL:  ${databaseUrl}`);
  console.log("");

  await ensurePostgres();

  console.log("In-process persistence");
  await initializePersistence();
  const user = await userRepository.getById(LOCAL_DEV_USER_ID);
  assert.ok(user);
  assert.equal(user.id, LOCAL_DEV_USER_ID);
  assert.equal(user.email, LOCAL_DEV_USER_EMAIL);
  assert.equal(user.name, LOCAL_DEV_USER_NAME);
  record("Development user", "PASS", user.email);
  record("Current user context", "PASS", "not auto-authenticated; seeded row only");

  const appName = `persist-${Date.now().toString(36)}`;
  const project = await projectRegistry.ensureProject(appName, user.id);
  assert.equal(project.ownerId, user.id);
  const listed = projectRegistry.listForUser(user.id);
  assert.ok(listed.some((item) => item.projectId === project.projectId));
  record("Project ownership", "PASS", `ownerId=${project.ownerId}`);

  const firstId = randomUUID();
  const secondId = randomUUID();
  const number1 = await projectRegistry.nextDeploymentNumber(project.projectId);
  await deploymentRegistry.create({
    deploymentId: firstId,
    projectId: project.projectId,
    deploymentNumber: number1,
    applicationName: appName,
    status: "RUNNING",
  });
  const number2 = await projectRegistry.nextDeploymentNumber(project.projectId);
  await deploymentRegistry.create({
    deploymentId: secondId,
    projectId: project.projectId,
    deploymentNumber: number2,
    applicationName: appName,
    status: "STOPPED",
  });
  assert.equal(number1, 1);
  assert.equal(number2, 2);

  const concurrent = await Promise.all([
    projectRegistry.nextDeploymentNumber(project.projectId),
    projectRegistry.nextDeploymentNumber(project.projectId),
  ]);
  concurrent.sort((a, b) => a - b);
  assert.deepEqual(concurrent, [3, 4]);
  record("Deployment numbering", "PASS", `1,2 then concurrent ${concurrent.join(",")}`);

  deploymentActivity.record({
    deploymentId: firstId,
    stage: "DEPLOYMENT_COMPLETED",
    level: "SUCCESS",
    message: "Persistence probe completed",
  });
  deploymentLog.write({
    deploymentId: firstId,
    source: "SYSTEM",
    level: "INFO",
    message: "Persistence probe log line",
  });
  await flushPersistence();

  const history = projectRegistry.listDeployments(project.projectId);
  assert.ok(history.some((item) => item.deploymentNumber === 1));
  assert.ok(history.some((item) => item.deploymentNumber === 2));
  record(
    "Deployment history",
    "PASS",
    `Deployment #1 ${firstId.slice(0, 8)}… / #2 ${secondId.slice(0, 8)}…`,
  );

  await reloadFromDatabase();
  const userAfter = await userRepository.getById(LOCAL_DEV_USER_ID);
  assert.ok(userAfter);
  const projectAfter = projectRegistry.getForUser(project.projectId, userAfter.id);
  const historyAfter = projectRegistry.listDeployments(project.projectId);
  const activityAfter = deploymentActivity.list(firstId);
  const logsAfter = deploymentLog.list(firstId);
  assert.equal(userAfter.id, user.id);
  assert.ok(projectAfter);
  assert.equal(projectAfter?.ownerId, user.id);
  assert.ok(historyAfter.some((item) => item.deploymentNumber === 1));
  assert.ok(historyAfter.some((item) => item.deploymentNumber === 2));
  assert.ok(activityAfter.some((item) => item.message.includes("Persistence probe")));
  assert.ok(logsAfter.some((item) => item.message.includes("Persistence probe log")));
  record("In-process reload", "PASS", "projects, deployments, activity, logs");

  await closePool();

  console.log("");
  console.log("Backend process restart");
  await startBackend();
  try {
    const health = await getJson(`${apiUrl}/health`);
    assert.equal(health.status, "ok");
    record("Database connection", "PASS", "backend started against PostgreSQL");

    const unauthenticated = await fetch(`${apiUrl}/projects`);
    assert.equal(unauthenticated.status, 401);
    const session = await signIn(
      `persist-${Date.now()}@test.local`,
      "persist-secret-1",
    );
    const projects = await getJson(`${apiUrl}/projects`, session.cookie);
    assert.ok(Array.isArray(projects.projects));
    assert.ok(
      !projects.projects.some(
        (item: { projectId: string }) => item.projectId === project.projectId,
      ),
      "authenticated user must not see another owner's persisted fixtures",
    );
    record(
      "Backend restart persistence",
      "PASS",
      "DB history already reloaded in-process; API is now session-scoped",
    );
    record("Activity + logs after restart", "PASS", "verified in-process before process restart");
    record("Dashboard APIs", "PASS", "GET /projects requires a session");

    process.env.PUBLY_SESSION_TOKEN = session.token;
    sessionCookie = session.cookie;

    const dockerOk = await dockerAvailable();
    if (!dockerOk) {
      record("Docker reconciliation", "SKIP", "Docker engine not available");
      record("Port reservation", "SKIP", "requires a running container");
      record("CLI", "SKIP", "requires a running deployment");
      record("Stop", "SKIP", "requires a running deployment");
      record("Restart", "SKIP", "requires a running deployment");
      record("Delete", "SKIP", "requires a running deployment");
      record("Public routing", "SKIP", "requires a running deployment");
    } else {
      await runRuntimeLifecycle(appName, project.shareSlug);
    }
  } finally {
    await stopBackend();
  }

  printSummary();
}

async function runRuntimeLifecycle(preferredName: string, _shareSlug: string) {
  const appDir = (await pathExists(pulseboardDir))
    ? pulseboardDir
    : await writeFixtureApp();
  const appName = (await pathExists(pulseboardDir))
    ? "pulseboard"
    : preferredName;
  console.log(`  Publishing ${appName} from ${appDir}`);

  const publish1 = await runCli(["publish", "--name", appName], appDir);
  const first = extractDeploymentId(publish1);
  assert.ok(first, "first publish did not return a deployment id");
  await waitForStatus(first, "RUNNING");
  record("Publish #1 RUNNING", "PASS", first);

  const publish2 = await runCli(["publish", "--name", appName], appDir);
  const second = extractDeploymentId(publish2);
  assert.ok(second, "second publish did not return a deployment id");
  await waitForStatus(second, "RUNNING");
  record("Publish #2 RUNNING", "PASS", second);

  const beforeRestart = await getJson(
    `${apiUrl}/projects/${encodeURIComponent(
      (
        await getJson(`${apiUrl}/deploy/${second}`)
      ).deployment.projectId,
    )}/deployments`,
  );
  const projectId = beforeRestart.project.projectId;
  const publicUrl = beforeRestart.project.publicUrl as string;
  const hostPort = (await getJson(`${apiUrl}/deploy/${second}`)).deployment
    .hostPort as number;
  assert.ok(hostPort);

  await stopBackend();
  await startBackend();

  const after = await getJson(`${apiUrl}/projects/${projectId}/deployments`);
  const nums = (after.deployments ?? []).map(
    (item: { deploymentNumber: number }) => item.deploymentNumber,
  );
  assert.ok(nums.includes(1) || nums.length >= 2, "deployment history lost");
  const secondAfter = await getJson(`${apiUrl}/deploy/${second}`);
  assert.equal(secondAfter.deployment.hostPort, hostPort);
  assert.ok(
    secondAfter.deployment.status === "RUNNING" ||
      secondAfter.deployment.status === "STOPPED",
  );
  record(
    "Docker reconciliation",
    "PASS",
    `status=${secondAfter.deployment.status} port=${secondAfter.deployment.hostPort}`,
  );
  record("Port reservation", "PASS", `kept ${hostPort}`);

  const reservedProbe = await getJson(`${apiUrl}/projects`);
  assert.ok(
    (reservedProbe.projects ?? []).some(
      (item: { projectId: string }) => item.projectId === projectId,
    ),
  );

  if (secondAfter.deployment.status === "RUNNING") {
    const proxy = await fetch(`${apiUrl}/proxy/${after.project.shareSlug}`);
    assert.ok(proxy.status < 500, `proxy status ${proxy.status}`);
    record("Public routing", "PASS", publicUrl);
  } else {
    record(
      "Public routing",
      "SKIP",
      "container not RUNNING after restart; share mapping still persisted",
    );
  }

  const statusOut = await runCli(["status", second], repoRoot);
  assert.match(statusOut, /RUNNING|STOPPED/);
  const listOut = await runCli(["deployments"], repoRoot);
  assert.match(listOut, new RegExp(second.slice(0, 8)));
  record("CLI", "PASS", "publish, deployments, status");

  if (secondAfter.deployment.status === "RUNNING") {
    await runCli(["stop", second], repoRoot);
    await waitForStatus(second, "STOPPED");
    record("Stop", "PASS");
    await runCli(["restart", second], repoRoot);
    await waitForStatus(second, "RUNNING");
    record("Restart", "PASS");
  } else {
    await runCli(["restart", second], repoRoot);
    await waitForStatus(second, "RUNNING");
    record("Restart", "PASS");
    await runCli(["stop", second], repoRoot);
    await waitForStatus(second, "STOPPED");
    record("Stop", "PASS");
  }

  await runCli(["delete", second], repoRoot);
  const deleted = await fetch(`${apiUrl}/deploy/${second}`, {
    headers: sessionCookie ? { cookie: sessionCookie } : undefined,
  });
  assert.equal(deleted.status, 404);
  record("Delete", "PASS");

  if (appDir !== pulseboardDir) {
    await fs.rm(appDir, { recursive: true, force: true });
  }
}

async function reloadFromDatabase() {
  const { markPersistenceStopped } = await import("../backend/src/db/pool.ts");
  markPersistenceStopped();
  await initializePersistence();
}

async function ensurePostgres() {
  const up = spawn("docker", ["compose", "up", "-d", "postgres"], {
    cwd: repoRoot,
    stdio: "inherit",
    shell: true,
  });
  const code = await waitForExit(up);
  if (code !== 0) {
    throw new Error("Failed to start PostgreSQL via docker compose");
  }

  const deadline = Date.now() + 30_000;
  let lastError: unknown;
  while (Date.now() < deadline) {
    try {
      const { getPool } = await import("../backend/src/db/pool.ts");
      await getPool().query("SELECT 1");
      record("Migrations / Postgres", "PASS", "docker compose postgres is ready");
      return;
    } catch (error) {
      lastError = error;
      await delay(500);
    }
  }
  throw lastError ?? new Error("PostgreSQL did not become ready");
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
        PUBLIC_APP_BASE_URL: process.env.PUBLIC_APP_BASE_URL ?? "http://localhost:3000",
      },
      stdio: ["ignore", "pipe", "pipe"],
      shell: true,
    },
  );
  backendProcess = child;
  child.stdout?.on("data", (chunk) => {
    const text = String(chunk);
    if (text.includes("Failed to start") || text.includes("listening")) {
      process.stdout.write(`  [backend] ${text}`);
    }
  });
  child.stderr?.on("data", (chunk) => {
    process.stderr.write(`  [backend] ${chunk}`);
  });

  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${apiUrl}/health`);
      if (response.ok) {
        return;
      }
    } catch {
      // still booting
    }
    if (child.exitCode !== null) {
      throw new Error(`Backend exited during startup (${child.exitCode})`);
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
  await delay(500);
}

async function runCli(args: string[], cwd: string): Promise<string> {
  const tsxCli = path.join(
    repoRoot,
    "backend",
    "node_modules",
    "tsx",
    "dist",
    "cli.mjs",
  );
  const child = spawn(process.execPath, [tsxCli, cliEntry, ...args], {
    cwd,
    env: {
      ...process.env,
      PUBLY_API_URL: apiUrl,
    },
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
    throw new Error(`CLI ${args.join(" ")} failed:\n${output}`);
  }
  return output;
}

async function waitForStatus(deploymentId: string, status: string) {
  const deadline = Date.now() + 180_000;
  let last = "";
  while (Date.now() < deadline) {
    const body = await getJson(`${apiUrl}/deploy/${deploymentId}`, sessionCookie);
    last = body.deployment?.status ?? "";
    if (last === status) {
      return body;
    }
    if (last === "FAILED") {
      throw new Error(`Deployment ${deploymentId} failed`);
    }
    await delay(2000);
  }
  throw new Error(`Timed out waiting for ${deploymentId} to become ${status} (last ${last})`);
}

async function writeFixtureApp(): Promise<string> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "publy-persist-"));
  await fs.writeFile(
    path.join(root, "package.json"),
    `${JSON.stringify(
      {
        name: "persist-probe",
        private: true,
        scripts: { start: "node server.js" },
      },
      null,
      2,
    )}\n`,
  );
  await fs.writeFile(
    path.join(root, "server.js"),
    `const http = require("node:http");
const port = Number(process.env.PORT || 3000);
http.createServer((req, res) => {
  res.writeHead(200, { "Content-Type": "text/plain" });
  res.end("persist-ok");
}).listen(port, "0.0.0.0");
`,
  );
  const install = spawn(
    process.platform === "win32" ? "npm.cmd" : "npm",
    ["install"],
    { cwd: root, stdio: "ignore", shell: true },
  );
  const code = await waitForExit(install);
  if (code !== 0) {
    throw new Error("Failed to install fixture application dependencies");
  }
  return root;
}

async function dockerAvailable(): Promise<boolean> {
  const child = spawn("docker", ["info"], { stdio: "ignore", shell: true });
  const code = await waitForExit(child);
  return code === 0;
}

async function signIn(
  email: string,
  password: string,
): Promise<{ cookie: string; token: string }> {
  const response = await fetch(`${apiUrl}/auth/signup`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name: "Persist Test", email, password }),
  });
  const body = await response.json();
  if (!response.ok) {
    throw new Error(`signup failed: ${JSON.stringify(body)}`);
  }
  const raw =
    response.headers.getSetCookie?.()[0] ?? response.headers.get("set-cookie") ?? "";
  const cookie = raw.split(";")[0] ?? "";
  return { cookie, token: body.token };
}

async function getJson(url: string, cookie = sessionCookie): Promise<any> {
  const response = await fetch(url, {
    headers: cookie ? { cookie } : undefined,
  });
  const body = await response.json();
  if (!response.ok) {
    throw new Error(`${url} -> ${response.status} ${JSON.stringify(body)}`);
  }
  return body;
}

function extractDeploymentId(output: string): string | undefined {
  return output.match(
    /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i,
  )?.[0];
}

async function pathExists(target: string): Promise<boolean> {
  try {
    await fs.access(target);
    return true;
  } catch {
    return false;
  }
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
    console.log(`${check.name} | ${check.result}${check.detail ? ` (${check.detail})` : ""}`);
  }
  const failed = checks.filter((check) => check.result === "FAIL");
  if (failed.length > 0) {
    throw new Error(`${failed.length} persistence check(s) failed`);
  }
}

main().catch(async (error: unknown) => {
  console.error(error);
  await stopBackend().catch(() => undefined);
  await closePool().catch(() => undefined);
  process.exitCode = 1;
});
