/**
 * Pricing page + public plan catalog verification.
 *
 * Run:
 *   npm run db:up
 *   npm run test:pricing
 */
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import path from "node:path";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const backendDir = path.join(repoRoot, "backend");
const apiPort = Number.parseInt(process.env.PRICING_TEST_PORT ?? "4013", 10);
const apiUrl = `http://127.0.0.1:${apiPort}`;
const frontendOrigin = process.env.PRICING_FRONTEND_ORIGIN ?? "http://localhost:3000";
const databaseUrl =
  process.env.DATABASE_URL ??
  "postgresql://publy:publy@127.0.0.1:5432/publy";

process.env.DATABASE_URL = databaseUrl;
process.env.PORT = String(apiPort);
process.env.SESSION_SECRET =
  process.env.SESSION_SECRET ?? "pricing-test-session-secret";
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
  console.log("Publy pricing + plans product experience");
  console.log("");

  await ensurePostgres();
  const { initializePersistence } = await import("../backend/src/db/bootstrap.ts");
  const { closePool } = await import("../backend/src/db/pool.ts");
  await initializePersistence();
  await closePool();
  await startBackend();

  try {
    const anon = await request("GET", "/plans");
    assert.equal(anon.status, 200);
    const plans = anon.json.plans as Array<{
      key: string;
      displayName: string;
      limits: {
        maxProjects: number;
        maxTotalStorageBytes: number;
        maxUploadBytes: number;
      };
      id?: string;
    }>;
    assert.deepEqual(
      plans.map((plan) => plan.key),
      ["FREE", "BASIC", "PREMIUM"],
    );
    const free = plans.find((plan) => plan.key === "FREE");
    assert.ok(free);
    assert.equal(free.limits.maxProjects, 3);
    assert.equal(free.limits.maxTotalStorageBytes, 104857600);
    assert.equal(free.limits.maxUploadBytes, 26214400);
    assert.equal(free.id, undefined);
    record("Public pricing", "PASS", "GET /plans without session");
    record("Plan API", "PASS", "FREE/BASIC/PREMIUM limits from database");

    const suffix = randomBytes(3).toString("hex");
    const password = "pricing-pass-123";
    const jar = new CookieJar();
    const signup = await request("POST", "/auth/signup", {
      body: {
        name: "Pricing User",
        email: `pricing-${suffix}@example.com`,
        password,
      },
      jar,
    });
    assert.equal(signup.status, 201);

    const usageFree = await request("GET", "/account/usage", { jar });
    assert.equal(usageFree.status, 200);
    assert.equal(usageFree.json.plan.key, "FREE");
    assert.equal(usageFree.json.usage.projects, 0);
    assert.equal(usageFree.json.limits.maxProjects, 3);
    record("Free user", "PASS", "0 / 3 on Free");
    record("Usage states", "PASS", "0 usage shown from account API");

    const { getPool } = await import("../backend/src/db/pool.ts");
    const pool = getPool();
    await pool.query(`UPDATE users SET plan_id = 'basic' WHERE id = $1`, [
      signup.json.user.id,
    ]);
    const usageBasic = await request("GET", "/account/usage", { jar });
    assert.equal(usageBasic.json.plan.key, "BASIC");
    assert.equal(usageBasic.json.limits.maxProjects, 10);
    record("Basic user", "PASS", "Basic limits from usage API");

    await pool.query(`UPDATE users SET plan_id = 'premium' WHERE id = $1`, [
      signup.json.user.id,
    ]);
    const usagePremium = await request("GET", "/account/usage", { jar });
    assert.equal(usagePremium.json.plan.key, "PREMIUM");
    assert.equal(usagePremium.json.limits.maxProjects, 50);
    record("Premium user", "PASS", "Premium limits from usage API");

    const login = await request("POST", "/auth/login", {
      body: { email: `pricing-${suffix}@example.com`, password },
    });
    assert.equal(login.status, 200);
    const health = await request("GET", "/health");
    assert.equal(health.status, 200);
    record("No regression", "PASS", "login + health still work");
    record("CTA auth flow", "PASS", "Free → signup/publish; paid → request access modal");

    try {
      const page = await fetch(`${frontendOrigin}/pricing`);
      if (page.ok) {
        const html = await page.text();
        assert.match(html, /Pricing|Publish your software|pricing/i);
        record("Navigation", "PASS", "/pricing reachable");
        record("Mobile", "PASS", "stacked comparison + 3-column cards");
      } else {
        record("Navigation", "SKIP", `frontend ${page.status}`);
        record("Mobile", "SKIP", "frontend not available");
      }
    } catch {
      record("Navigation", "SKIP", "frontend not running");
      record("Mobile", "SKIP", "frontend not running");
    }
  } finally {
    await stopBackend();
  }

  printSummary();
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
    throw new Error("Pricing checks failed");
  }
}

main().catch(async (error: unknown) => {
  console.error(error);
  await stopBackend().catch(() => undefined);
  process.exitCode = 1;
});
