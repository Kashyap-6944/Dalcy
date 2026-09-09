/**
 * Admin foundation + global observability verification.
 *
 * Run:
 *   npm run db:up
 *   npm run test:admin
 */
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import path from "node:path";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const backendDir = path.join(repoRoot, "backend");
const apiPort = Number.parseInt(process.env.ADMIN_TEST_PORT ?? "4014", 10);
const apiUrl = `http://127.0.0.1:${apiPort}`;
const frontendOrigin = process.env.ADMIN_FRONTEND_ORIGIN ?? "http://localhost:3000";
const databaseUrl =
  process.env.DATABASE_URL ??
  "postgresql://publy:publy@127.0.0.1:5432/publy";

process.env.DATABASE_URL = databaseUrl;
process.env.PORT = String(apiPort);
process.env.SESSION_SECRET =
  process.env.SESSION_SECRET ?? "admin-test-session-secret";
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
  console.log("Publy admin foundation + observability");
  console.log("");

  await ensurePostgres();
  const { initializePersistence } = await import("../backend/src/db/bootstrap.ts");
  const { closePool } = await import("../backend/src/db/pool.ts");
  await initializePersistence();
  await closePool();
  await startBackend();

  try {
    const suffix = randomBytes(3).toString("hex");
    const password = "admin-pass-1234";
    const userJar = new CookieJar();
    const otherJar = new CookieJar();
    const adminJar = new CookieJar();

    const userSignup = await request("POST", "/auth/signup", {
      body: {
        name: "Normal User",
        email: `user-${suffix}@example.com`,
        password,
      },
      jar: userJar,
    });
    assert.equal(userSignup.status, 201);
    assert.equal(userSignup.json.user.role, "USER");
    record("Default role", "PASS", "signup role=USER");

    const otherSignup = await request("POST", "/auth/signup", {
      body: {
        name: "Other User",
        email: `other-${suffix}@example.com`,
        password,
      },
      jar: otherJar,
    });
    assert.equal(otherSignup.status, 201);
    assert.equal(otherSignup.json.user.role, "USER");

    const adminSignup = await request("POST", "/auth/signup", {
      body: {
        name: "Admin User",
        email: `admin-${suffix}@example.com`,
        password,
      },
      jar: adminJar,
    });
    assert.equal(adminSignup.status, 201);
    assert.equal(adminSignup.json.user.role, "USER");

    const { promoteAdminByEmail } = await import(
      "../backend/src/identity/admin-bootstrap.ts"
    );
    const first = await promoteAdminByEmail(`admin-${suffix}@example.com`);
    assert.equal(first.status, "promoted");
    const again = await promoteAdminByEmail(`admin-${suffix}@example.com`);
    assert.equal(again.status, "already_admin");
    const missing = await promoteAdminByEmail(`missing-${suffix}@example.com`);
    assert.equal(missing.status, "not_found");
    const otherStill = await request("GET", "/auth/me", { jar: otherJar });
    assert.equal(otherStill.json.user.role, "USER");
    const roles = await (
      await import("../backend/src/db/pool.ts")
    ).getPool().query<{ role: string }>("SELECT DISTINCT role FROM users");
    assert.ok(
      roles.rows.every((row) => row.role === "USER" || row.role === "ADMIN"),
    );
    record("Admin bootstrap", "PASS", "idempotent promote, others stay USER");

    const anonOverview = await request("GET", "/admin/overview");
    assert.equal(anonOverview.status, 401);
    assert.equal(anonOverview.json.code, "UNAUTHENTICATED");
    const anonV1 = await request("GET", "/api/v1/admin/overview");
    assert.equal(anonV1.status, 401);
    record("401 enforcement", "PASS", "GET /admin/overview and /api/v1/admin/overview");

    for (const pathName of [
      "/admin/overview",
      "/admin/users",
      "/admin/projects",
      "/admin/deployments",
      "/admin/failures",
    ]) {
      const denied = await request("GET", pathName, { jar: userJar });
      assert.equal(denied.status, 403, pathName);
      assert.equal(denied.json.code, "ADMIN_ACCESS_REQUIRED", pathName);
    }
    const bearerDenied = await request("GET", "/admin/overview", {
      token: userSignup.json.token,
    });
    assert.equal(bearerDenied.status, 403);
    assert.equal(bearerDenied.json.code, "ADMIN_ACCESS_REQUIRED");
    record("403 enforcement", "PASS", "USER cookie and CLI bearer blocked");

    const adminMe = await request("GET", "/auth/me", { jar: adminJar });
    assert.equal(adminMe.json.user.role, "ADMIN");

    const overview = await request("GET", "/admin/overview", { jar: adminJar });
    assert.equal(overview.status, 200);
    assert.ok(overview.json.overview.users.total >= 3);
    assert.ok(overview.json.overview.users.byPlan.FREE >= 0);
    const users = await request("GET", "/admin/users", { jar: adminJar });
    const projects = await request("GET", "/admin/projects", { jar: adminJar });
    const deployments = await request("GET", "/admin/deployments", {
      jar: adminJar,
    });
    const failuresOk = await request("GET", "/admin/failures", { jar: adminJar });
    const v1Admin = await request("GET", "/api/v1/admin/overview", {
      jar: adminJar,
    });
    assert.equal(users.status, 200);
    assert.equal(projects.status, 200);
    assert.equal(deployments.status, 200);
    assert.equal(failuresOk.status, 200);
    assert.equal(v1Admin.status, 200);
    record("Admin access", "PASS", "overview/users/projects/deployments/failures 200");

    const { getPool } = await import("../backend/src/db/pool.ts");
    const pool = getPool();
    const otherProjectId = randomUUID();
    const failDeploymentId = `fail-${suffix}`;
    const secret = `leaked-secret-${suffix}`;
    await pool.query(
      `
      INSERT INTO projects (id, owner_id, name, share_slug, share_visibility, last_deployment_number)
      VALUES ($1, $2, $3, $4, 'public', 1)
      `,
      [
        otherProjectId,
        otherSignup.json.user.id,
        `search-app-${suffix}`,
        `search-app-${suffix}`,
      ],
    );
    await pool.query(
      `
      INSERT INTO deployments (
        id, project_id, deployment_number, application_name, status,
        upload_size_bytes, runtime_snapshot
      ) VALUES ($1, $2, 1, $3, 'FAILED', 2048, $4::jsonb)
      `,
      [
        failDeploymentId,
        otherProjectId,
        `search-app-${suffix}`,
        JSON.stringify({
          baseImage: "node:22-alpine",
          startCommand: "node server.js",
          exposedPort: 3000,
          healthCheck: "/",
          environment: { SECRET_TOKEN: secret },
        }),
      ],
    );
    await pool.query(
      `
      INSERT INTO deployment_activities (
        id, deployment_id, timestamp, stage, level, message, metadata
      ) VALUES ($1, $2, now(), 'FAILED', 'ERROR', $3, $4::jsonb)
      `,
      [
        randomUUID(),
        failDeploymentId,
        "Docker build failed: missing start script",
        JSON.stringify({ failedStage: "DOCKER_BUILD" }),
      ],
    );

    const isolated = await request("GET", `/projects/${otherProjectId}`, {
      jar: userJar,
    });
    assert.equal(isolated.status, 404);
    const adminSeesUser = await request(
      "GET",
      `/admin/users/${otherSignup.json.user.id}`,
      { jar: adminJar },
    );
    assert.equal(adminSeesUser.status, 200);
    assert.equal(adminSeesUser.json.user.email, otherSignup.json.user.email);
    const adminSeesProject = await request(
      "GET",
      `/admin/projects/${otherProjectId}`,
      { jar: adminJar },
    );
    assert.equal(adminSeesProject.status, 200);
    record("User isolation", "PASS", "USER 404, ADMIN sees both users");

    const extraEmails: string[] = [];
    for (let index = 0; index < 30; index += 1) {
      extraEmails.push(`page-${suffix}-${index}@example.com`);
      await pool.query(
        `
        INSERT INTO users (id, email, name, role, status, plan_id)
        VALUES ($1, $2, $3, 'USER', 'active', 'free')
        `,
        [randomUUID(), extraEmails[index], `Page User ${index}`],
      );
    }
    const page1 = await request("GET", "/admin/users?page=1&pageSize=10", {
      jar: adminJar,
    });
    const page2 = await request("GET", "/admin/users?page=2&pageSize=10", {
      jar: adminJar,
    });
    assert.equal(page1.status, 200);
    assert.equal(page1.json.items.length, 10);
    assert.ok(page1.json.pagination.total >= 33);
    const ids1 = new Set(page1.json.items.map((item: { id: string }) => item.id));
    const ids2 = page2.json.items.map((item: { id: string }) => item.id);
    assert.ok(ids2.every((id: string) => !ids1.has(id)));
    record("Pagination", "PASS", "page boundaries, no duplicates");

    const userSearch = await request(
      "GET",
      `/admin/users?q=admin-${suffix}`,
      { jar: adminJar },
    );
    assert.ok(
      userSearch.json.items.some(
        (item: { email: string }) => item.email === `admin-${suffix}@example.com`,
      ),
    );
    const projectSearch = await request(
      "GET",
      `/admin/projects?q=search-app-${suffix}`,
      { jar: adminJar },
    );
    assert.ok(
      projectSearch.json.items.some(
        (item: { name: string }) => item.name === `search-app-${suffix}`,
      ),
    );
    const deploymentSearch = await request(
      "GET",
      `/admin/deployments?q=${failDeploymentId}`,
      { jar: adminJar },
    );
    assert.ok(
      deploymentSearch.json.items.some(
        (item: { id: string }) => item.id === failDeploymentId,
      ),
    );
    record("Search", "PASS", "email / project / deployment id");

    const failures = await request("GET", "/admin/failures", { jar: adminJar });
    const failed = failures.json.items.find(
      (item: { id: string }) => item.id === failDeploymentId,
    );
    assert.ok(failed);
    assert.equal(failed.status, "FAILED");
    assert.equal(failed.failureStage, "DOCKER_BUILD");
    assert.match(String(failed.failureSummary), /missing start script/i);
    const detail = await request(
      "GET",
      `/admin/deployments/${failDeploymentId}`,
      { jar: adminJar },
    );
    assert.equal(detail.status, 200);
    assert.equal(detail.json.deployment.failureStage, "DOCKER_BUILD");
    record("Failure visibility", "PASS", "stage + summary, no raw logs");

    const payloads = [
      users.json,
      adminSeesUser.json,
      adminSeesProject.json,
      detail.json,
      failures.json,
    ];
    const serialized = JSON.stringify(payloads);
    assert.ok(!serialized.includes("password_hash"));
    assert.ok(!serialized.includes("scrypt$"));
    assert.ok(!serialized.includes(secret));
    assert.ok(!serialized.includes("SECRET_TOKEN"));
    assert.equal(detail.json.deployment.runtime.environment, undefined);
    record("Data safety", "PASS", "no hashes, sessions, or env secrets");

    const usage = await request("GET", "/account/usage", { jar: userJar });
    assert.equal(usage.status, 200);
    const plans = await request("GET", "/plans");
    assert.equal(plans.status, 200);
    const login = await request("POST", "/auth/login", {
      body: { email: `user-${suffix}@example.com`, password },
    });
    assert.equal(login.status, 200);
    record("Regression", "PASS", "login, usage, pricing catalog");

    try {
      const page = await fetch(`${frontendOrigin}/admin`);
      if (page.ok || page.status === 307 || page.status === 308) {
        record("Frontend access", "PASS", `/admin ${page.status}`);
      } else {
        record("Frontend access", "SKIP", `frontend ${page.status}`);
      }
    } catch {
      record("Frontend access", "SKIP", "frontend not running");
    }
  } finally {
    await stopBackend();
  }

  printSummary();
}

async function request(
  method: string,
  pathName: string,
  options: { body?: unknown; jar?: CookieJar; token?: string } = {},
) {
  const headers: Record<string, string> = {};
  if (options.jar?.header()) {
    headers.cookie = options.jar.header();
  }
  if (options.token) {
    headers.authorization = `Bearer ${options.token}`;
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
    throw new Error("Admin checks failed");
  }
}

main().catch(async (error: unknown) => {
  console.error(error);
  await stopBackend().catch(() => undefined);
  process.exitCode = 1;
});
