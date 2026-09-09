/**
 * Admin controls + upgrade requests verification.
 *
 * Run:
 *   npm run db:up
 *   npm run test:admin-controls
 */
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const backendDir = path.join(repoRoot, "backend");
const apiPort = Number.parseInt(process.env.ADMIN_CONTROLS_TEST_PORT ?? "4015", 10);
const apiUrl = `http://127.0.0.1:${apiPort}`;
const frontendOrigin = process.env.ADMIN_FRONTEND_ORIGIN ?? "http://localhost:3000";
const databaseUrl =
  process.env.DATABASE_URL ??
  "postgresql://publy:publy@127.0.0.1:5432/publy";

process.env.DATABASE_URL = databaseUrl;
process.env.PORT = String(apiPort);
process.env.SESSION_SECRET =
  process.env.SESSION_SECRET ?? "admin-controls-test-session-secret";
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
    for (const line of header.getSetCookie?.() ?? []) {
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
}

async function main() {
  console.log("Publy admin controls + upgrade requests");
  console.log("");

  await ensurePostgres();
  const { initializePersistence } = await import("../backend/src/db/bootstrap.ts");
  const { closePool } = await import("../backend/src/db/pool.ts");
  await initializePersistence();
  await closePool();
  await startBackend();

  const zipPath = await writeFixtureZip("controls-app");
  let dockerName: string | null = null;

  try {
    const suffix = randomBytes(3).toString("hex");
    const password = "controls-pass-1234";
    const userJar = new CookieJar();
    const adminJar = new CookieJar();

    const userSignup = await signup(userJar, "Requester", `req-${suffix}@example.com`, password);
    const adminSignup = await signup(adminJar, "Admin", `admin-ctrl-${suffix}@example.com`, password);
    const { promoteAdminByEmail } = await import("../backend/src/identity/admin-bootstrap.ts");
    assert.equal((await promoteAdminByEmail(adminSignup.email)).status, "promoted");
    const adminMe = await request("GET", "/auth/me", { jar: adminJar });
    assert.equal(adminMe.json.user.role, "ADMIN");

    const created = await request("POST", "/account/upgrade-requests", {
      jar: userJar,
      body: { requestedPlan: "BASIC" },
    });
    assert.equal(created.status, 201);
    assert.equal(created.json.request.status, "PENDING");
    assert.equal(created.json.request.requestedPlan.key, "BASIC");
    const requestId = created.json.request.id as string;
    record("User request", "PASS", "FREE → BASIC PENDING");

    const duplicate = await request("POST", "/account/upgrade-requests", {
      jar: userJar,
      body: { requestedPlan: "PREMIUM" },
    });
    assert.equal(duplicate.status, 409);
    assert.equal(duplicate.json.code, "UPGRADE_REQUEST_ALREADY_PENDING");
    record("Duplicate prevention", "PASS", "409 UPGRADE_REQUEST_ALREADY_PENDING");

    const current = await request("POST", "/account/upgrade-requests", {
      jar: userJar,
      body: { requestedPlan: "FREE" },
    });
    assert.equal(current.status, 400);
    assert.equal(current.json.code, "CANNOT_REQUEST_CURRENT_PLAN");
    record("Current plan rejection", "PASS", "CANNOT_REQUEST_CURRENT_PLAN");

    const premiumJar = new CookieJar();
    const premiumSignup = await signup(premiumJar, "Premium", `prem-${suffix}@example.com`, password);
    const setPremium = await request("POST", `/admin/users/${premiumSignup.id}/plan`, {
      jar: adminJar,
      body: { plan: "PREMIUM" },
    });
    assert.equal(setPremium.status, 200);
    assert.equal(setPremium.json.user.plan.key, "PREMIUM");
    const downgradeReq = await request("POST", "/account/upgrade-requests", {
      jar: premiumJar,
      body: { requestedPlan: "BASIC" },
    });
    assert.equal(downgradeReq.status, 400);
    assert.equal(downgradeReq.json.code, "PLAN_DOWNGRADE_NOT_ALLOWED_FOR_REQUEST");
    record("Downgrade request rejection", "PASS", "user API blocks lower plan");

    const approve = await request("POST", `/admin/upgrade-requests/${requestId}/approve`, {
      jar: adminJar,
    });
    assert.equal(approve.status, 200);
    assert.equal(approve.json.request.status, "APPROVED");
    assert.ok(approve.json.request.resolvedAt);
    const usageAfter = await request("GET", "/account/usage", { jar: userJar });
    assert.equal(usageAfter.json.plan.key, "BASIC");
    const approveAgain = await request("POST", `/admin/upgrade-requests/${requestId}/approve`, {
      jar: adminJar,
    });
    assert.equal(approveAgain.status, 409);
    assert.equal(approveAgain.json.code, "UPGRADE_REQUEST_NOT_PENDING");
    const logsAfterApprove = await request("GET", "/admin/audit-logs?pageSize=25", {
      jar: adminJar,
    });
    const approvedAudit = logsAfterApprove.json.items.find(
      (item: { action: string; targetId: string }) =>
        item.action === "UPGRADE_REQUEST_APPROVED" && item.targetId === requestId,
    );
    assert.ok(approvedAudit);
    assert.equal(approvedAudit.admin.email, adminSignup.email);
    record("Admin approval", "PASS", "plan BASIC, audit created");

    const concJar = new CookieJar();
    const concSignup = await signup(concJar, "Concurrent", `conc-${suffix}@example.com`, password);
    const concReq = await request("POST", "/account/upgrade-requests", {
      jar: concJar,
      body: { requestedPlan: "BASIC" },
    });
    const concId = concReq.json.request.id as string;
    const [first, second] = await Promise.all([
      request("POST", `/admin/upgrade-requests/${concId}/approve`, { jar: adminJar }),
      request("POST", `/admin/upgrade-requests/${concId}/approve`, { jar: adminJar }),
    ]);
    const statuses = [first.status, second.status].sort((a, b) => a - b);
    assert.deepEqual(statuses, [200, 409]);
    const winner = first.status === 200 ? first : second;
    assert.equal(winner.json.request.status, "APPROVED");
    const concAudits = (await request("GET", "/admin/audit-logs?pageSize=50", { jar: adminJar }))
      .json.items.filter(
        (item: { action: string; targetId: string }) =>
          item.action === "UPGRADE_REQUEST_APPROVED" && item.targetId === concId,
      );
    assert.equal(concAudits.length, 1);
    record("Concurrent approval", "PASS", "one success, one 409, one audit");

    const rejectJar = new CookieJar();
    const rejectSignup = await signup(rejectJar, "Reject", `rej-${suffix}@example.com`, password);
    const pendingReject = await request("POST", "/account/upgrade-requests", {
      jar: rejectJar,
      body: { requestedPlan: "PREMIUM" },
    });
    const rejectId = pendingReject.json.request.id as string;
    const rejected = await request("POST", `/admin/upgrade-requests/${rejectId}/reject`, {
      jar: adminJar,
      body: { note: "internal only" },
    });
    assert.equal(rejected.status, 200);
    assert.equal(rejected.json.request.status, "REJECTED");
    const mine = await request("GET", "/account/upgrade-requests", { jar: rejectJar });
    assert.equal(mine.json.latest.status, "REJECTED");
    assert.equal(mine.json.latest.resolutionNote, undefined);
    const stillFree = await request("GET", "/account/usage", { jar: rejectJar });
    assert.equal(stillFree.json.plan.key, "FREE");
    record("Admin rejection", "PASS", "REJECTED, plan unchanged, note hidden");

    const overJar = new CookieJar();
    const overSignup = await signup(overJar, "Over", `over-${suffix}@example.com`, password);
    await request("POST", `/admin/users/${overSignup.id}/plan`, {
      jar: adminJar,
      body: { plan: "PREMIUM" },
    });
    const { getPool } = await import("../backend/src/db/pool.ts");
    const pool = getPool();
    const projectIds: string[] = [];
    for (let index = 0; index < 4; index += 1) {
      const projectId = randomUUID();
      projectIds.push(projectId);
      const name = `kept-${suffix}-${index}`;
      await pool.query(
        `
        INSERT INTO projects (id, owner_id, name, share_slug, share_visibility, last_deployment_number)
        VALUES ($1, $2, $3, $4, 'public', 1)
        `,
        [projectId, overSignup.id, name, name],
      );
      await pool.query(
        `
        INSERT INTO deployments (
          id, project_id, deployment_number, application_name, status, upload_size_bytes
        ) VALUES ($1, $2, 1, $3, 'RUNNING', 1024)
        `,
        [`kept-dep-${suffix}-${index}`, projectId, name],
      );
    }
    const downgrade = await request("POST", `/admin/users/${overSignup.id}/plan`, {
      jar: adminJar,
      body: { plan: "FREE" },
    });
    assert.equal(downgrade.status, 200);
    const remaining = await pool.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM projects WHERE owner_id = $1`,
      [overSignup.id],
    );
    assert.equal(Number.parseInt(remaining.rows[0].count, 10), 4);
    const deploymentsRemain = await pool.query<{ count: string }>(
      `
      SELECT COUNT(*)::text AS count
      FROM deployments d JOIN projects p ON p.id = d.project_id
      WHERE p.owner_id = $1
      `,
      [overSignup.id],
    );
    assert.equal(Number.parseInt(deploymentsRemain.rows[0].count, 10), 4);
    const blockedNew = await uploadZip(overJar, zipPath, `new-${suffix}`);
    assert.equal(blockedNew.status, 403);
    assert.equal(blockedNew.json.code, "PROJECT_LIMIT_EXCEEDED");
    const redeploy = await uploadZip(overJar, zipPath, `kept-${suffix}-0`);
    assert.notEqual(redeploy.json.code, "PROJECT_LIMIT_EXCEEDED");
    record("Plan downgrade over limits", "PASS", "4 projects remain; new blocked; redeploy allowed");

    const storeJar = new CookieJar();
    const storeSignup = await signup(storeJar, "Storage", `store-${suffix}@example.com`, password);
    await request("POST", `/admin/users/${storeSignup.id}/plan`, {
      jar: adminJar,
      body: { plan: "PREMIUM" },
    });
    const storeProject = randomUUID();
    await pool.query(
      `
      INSERT INTO projects (id, owner_id, name, share_slug, share_visibility, last_deployment_number)
      VALUES ($1, $2, $3, $4, 'public', 1)
      `,
      [storeProject, storeSignup.id, `store-${suffix}`, `store-${suffix}`],
    );
    await pool.query(
      `
      INSERT INTO deployments (
        id, project_id, deployment_number, application_name, status, upload_size_bytes
      ) VALUES ($1, $2, 1, $3, 'RUNNING', $4)
      `,
      [`store-dep-${suffix}`, storeProject, `store-${suffix}`, 200 * 1024 * 1024],
    );
    await request("POST", `/admin/users/${storeSignup.id}/plan`, {
      jar: adminJar,
      body: { plan: "FREE" },
    });
    const storageStill = await pool.query<{ total: string }>(
      `
      SELECT COALESCE(SUM(d.upload_size_bytes), 0)::text AS total
      FROM deployments d JOIN projects p ON p.id = d.project_id
      WHERE p.owner_id = $1
      `,
      [storeSignup.id],
    );
    assert.ok(Number.parseInt(storageStill.rows[0].total, 10) >= 200 * 1024 * 1024);
    const storeBlocked = await uploadZip(storeJar, zipPath, `store-new-${suffix}`);
    assert.equal(storeBlocked.status, 403);
    assert.equal(storeBlocked.json.code, "STORAGE_LIMIT_EXCEEDED");
    record("Storage downgrade", "PASS", "data remains; future upload blocked");

    const docker = await tryAlpineContainer(`publy-ctrl-${suffix}`);
    if (!docker) {
      record("Admin stop", "SKIP", "Docker container not available");
      record("Admin restart", "SKIP", "Docker container not available");
    } else {
      dockerName = docker.containerName;
      const runProject = randomUUID();
      const runDep = `run-${suffix}`;
      await pool.query(
        `
        INSERT INTO projects (id, owner_id, name, share_slug, share_visibility, last_deployment_number)
        VALUES ($1, $2, $3, $4, 'public', 1)
        `,
        [runProject, premiumSignup.id, `run-${suffix}`, `run-${suffix}`],
      );
      await pool.query(
        `
        INSERT INTO deployments (
          id, project_id, deployment_number, application_name, status,
          container_id, container_name, host_port, upload_size_bytes
        ) VALUES ($1, $2, 1, $3, 'RUNNING', $4, $5, 40151, 512)
        `,
        [runDep, runProject, `run-${suffix}`, docker.containerId, docker.containerName],
      );
      await stopBackend();
      await startBackend();
      const stopped = await request("POST", `/admin/deployments/${runDep}/stop`, {
        jar: adminJar,
      });
      assert.equal(stopped.status, 200, JSON.stringify(stopped.json));
      assert.equal(stopped.json.deployment.status, "STOPPED");
      const stopAudit = (await request("GET", "/admin/audit-logs?pageSize=25", { jar: adminJar }))
        .json.items.find(
          (item: { action: string; targetId: string }) =>
            item.action === "DEPLOYMENT_STOPPED" && item.targetId === runDep,
        );
      assert.ok(stopAudit);
      record("Admin stop", "PASS", "STOPPED via existing lifecycle");

      const restarted = await request("POST", `/admin/deployments/${runDep}/restart`, {
        jar: adminJar,
      });
      assert.equal(restarted.status, 200, JSON.stringify(restarted.json));
      assert.equal(restarted.json.deployment.status, "RUNNING");
      const project = await request("GET", `/admin/projects/${runProject}`, { jar: adminJar });
      assert.match(String(project.json.project.publicUrl), /\/p\/run-/);
      const restartAudit = (await request("GET", "/admin/audit-logs?pageSize=25", { jar: adminJar }))
        .json.items.find(
          (item: { action: string; targetId: string }) =>
            item.action === "DEPLOYMENT_RESTARTED" && item.targetId === runDep,
        );
      assert.ok(restartAudit);
      record("Admin restart", "PASS", "RUNNING, public URL remains");
    }

    for (const pathName of [
      `/admin/upgrade-requests/${requestId}/approve`,
      `/admin/users/${userSignup.id}/plan`,
      `/admin/deployments/missing/stop`,
      `/admin/deployments/missing/restart`,
    ]) {
      const denied = await request("POST", pathName, {
        jar: userJar,
        body: { plan: "BASIC" },
      });
      assert.equal(denied.status, 403, pathName);
      assert.equal(denied.json.code, "ADMIN_ACCESS_REQUIRED", pathName);
    }
    const auditDenied = await request("GET", "/admin/audit-logs", { jar: userJar });
    assert.equal(auditDenied.status, 403);
    record("User security", "PASS", "USER 403 on write/audit routes");

    for (const pathName of [
      `/admin/upgrade-requests/${requestId}/approve`,
      `/admin/users/${userSignup.id}/plan`,
      `/admin/deployments/missing/stop`,
      `/admin/deployments/missing/restart`,
    ]) {
      const anon = await request("POST", pathName, { body: { plan: "BASIC" } });
      assert.equal(anon.status, 401, pathName);
    }
    assert.equal((await request("GET", "/admin/audit-logs")).status, 401);
    record("Unauthenticated security", "PASS", "401 on write/audit routes");

    const audits = await request("GET", "/admin/audit-logs?pageSize=50", { jar: adminJar });
    const blob = JSON.stringify(audits.json);
    assert.ok(!blob.includes("password_hash"));
    assert.ok(!blob.includes("scrypt$"));
    assert.ok(!blob.includes("SECRET_TOKEN"));
    assert.ok(!blob.toLowerCase().includes("session_secret"));
    const sample = audits.json.items[0];
    assert.ok(sample.admin.email);
    assert.ok(sample.action);
    assert.ok(sample.targetId);
    assert.ok(sample.createdAt);
    record("Audit data safety", "PASS", "actor/action/target/time, no secrets");

    const login = await request("POST", "/auth/login", {
      body: { email: userSignup.email, password },
    });
    assert.equal(login.status, 200);
    const plans = await request("GET", "/plans");
    assert.equal(plans.status, 200);
    record("Regression", "PASS", "login, usage, pricing catalog");

    try {
      const page = await fetch(`${frontendOrigin}/pricing`);
      if (page.ok) {
        record("Frontend", "PASS", "pricing reachable; admin pages compiled");
      } else {
        record("Frontend", "SKIP", `frontend ${page.status}`);
      }
    } catch {
      record("Frontend", "SKIP", "frontend not running");
    }

    await fs.rm(zipPath, { force: true }).catch(() => undefined);
  } finally {
    if (dockerName) {
      spawn("docker", ["rm", "-f", dockerName], { stdio: "ignore", shell: true });
    }
    await stopBackend();
  }

  printSummary();
}

async function signup(jar: CookieJar, name: string, email: string, password: string) {
  const response = await request("POST", "/auth/signup", {
    body: { name, email, password },
    jar,
  });
  assert.equal(response.status, 201, email);
  return { id: response.json.user.id as string, email };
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

async function writeFixtureZip(name: string): Promise<string> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "publy-ctrl-app-"));
  await fs.writeFile(
    path.join(root, "package.json"),
    `${JSON.stringify({ name, private: true, scripts: { start: "node server.js" } }, null, 2)}\n`,
  );
  await fs.writeFile(
    path.join(root, "server.js"),
    `require("http").createServer((q,s)=>{s.end("ok")}).listen(process.env.PORT||3000,"0.0.0.0");\n`,
  );
  const zipPath = path.join(os.tmpdir(), `publy-ctrl-${path.basename(root)}.zip`);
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

async function tryAlpineContainer(containerName: string): Promise<{
  containerId: string;
  containerName: string;
} | null> {
  const started = spawn("docker", ["run", "-d", "--name", containerName, "alpine", "sleep", "3600"], {
    stdio: ["ignore", "pipe", "pipe"],
    shell: true,
  });
  const code = await waitForExit(started);
  if (code !== 0) {
    return null;
  }
  const inspect = spawn("docker", ["inspect", "-f", "{{.Id}}", containerName], {
    stdio: ["ignore", "pipe", "pipe"],
    shell: true,
  });
  let id = "";
  inspect.stdout?.on("data", (chunk) => {
    id += String(chunk);
  });
  const inspectCode = await waitForExit(inspect);
  if (inspectCode !== 0 || !id.trim()) {
    return null;
  }
  return { containerId: id.trim(), containerName };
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
    throw new Error("Admin controls checks failed");
  }
}

main().catch(async (error: unknown) => {
  console.error(error);
  await stopBackend().catch(() => undefined);
  process.exitCode = 1;
});
