/**
 * Plans + usage metering + quota enforcement verification.
 *
 * Run:
 *   npm run db:up
 *   npm run test:plans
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
const apiPort = Number.parseInt(process.env.PLAN_TEST_PORT ?? "4012", 10);
const apiUrl = `http://127.0.0.1:${apiPort}`;
const databaseUrl =
  process.env.DATABASE_URL ??
  "postgresql://publy:publy@127.0.0.1:5432/publy";

process.env.DATABASE_URL = databaseUrl;
process.env.PORT = String(apiPort);
process.env.SESSION_SECRET =
  process.env.SESSION_SECRET ?? "plan-test-session-secret";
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
}

async function main() {
  console.log("Publy plans + usage + quota");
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
    const password = "correct-horse-battery";
    const jar = new CookieJar();
    const signup = await request("POST", "/auth/signup", {
      body: { name: "Plan User", email: `plan-${suffix}@example.com`, password },
      jar,
    });
    assert.equal(signup.status, 201);
    const userId = signup.json.user.id as string;

    const usage0 = await request("GET", "/account/usage", { jar });
    assert.equal(usage0.status, 200);
    assert.equal(usage0.json.plan.key, "FREE");
    assert.equal(usage0.json.usage.projects, 0);
    assert.equal(usage0.json.limits.maxProjects, 3);
    record("Default plan", "PASS", "FREE 0 / 3");

    const zipPath = await writeFixtureZip("quota-app");
    const names = [
      `alpha-${suffix}`,
      `beta-${suffix}`,
      `gamma-${suffix}`,
    ];
    const created: { projectId: string; deploymentId: string }[] = [];

    for (const [index, name] of names.entries()) {
      const uploaded = await uploadZip(jar, zipPath, name);
      assert.equal(uploaded.status, 201, JSON.stringify(uploaded.json));
      created.push({
        projectId: uploaded.json.projectId,
        deploymentId: uploaded.json.deploymentId,
      });
      const usage = await request("GET", "/account/usage", { jar });
      assert.equal(usage.json.usage.projects, index + 1);
      record(
        index === 0 ? "Project count" : `Project count ${index + 1}`,
        "PASS",
        `${index + 1} / 3`,
      );
    }

    const blockedNew = await uploadZip(jar, zipPath, `delta-${suffix}`);
    assert.equal(blockedNew.status, 403);
    assert.equal(blockedNew.json.code, "PROJECT_LIMIT_EXCEEDED");
    assert.equal(blockedNew.json.limit, 3);
    assert.equal(blockedNew.json.current, 3);
    const afterBlock = await request("GET", "/account/usage", { jar });
    assert.equal(afterBlock.json.usage.projects, 3);
    record("Project limit", "PASS", "new project rejected");

    const redeploy = await uploadZip(jar, zipPath, names[0]);
    assert.equal(redeploy.status, 201, JSON.stringify(redeploy.json));
    assert.equal(redeploy.json.projectId, created[0].projectId);
    assert.ok(redeploy.json.deploymentNumber >= 2);
    const afterRedeploy = await request("GET", "/account/usage", { jar });
    assert.equal(afterRedeploy.json.usage.projects, 3);
    record(
      "Existing project redeploy",
      "PASS",
      `deployment #${redeploy.json.deploymentNumber}`,
    );

    const { getPool } = await import("../backend/src/db/pool.ts");
    const pool = getPool();
    await pool.query(
      `
      INSERT INTO plans (
        id, key, display_name, max_projects,
        max_total_storage_bytes, max_upload_bytes
      ) VALUES ($1, $2, $3, 20, 800, 80)
      ON CONFLICT (id) DO UPDATE SET
        max_projects = 20,
        max_total_storage_bytes = 800,
        max_upload_bytes = 80
      `,
      [`tiny-${suffix}`, `TINY-${suffix}`, "Tiny"],
    );
    await pool.query(`UPDATE users SET plan_id = $1 WHERE id = $2`, [
      `tiny-${suffix}`,
      userId,
    ]);

    const oversized = await uploadZip(jar, zipPath, `oversize-${suffix}`);
    assert.equal(oversized.status, 413);
    assert.equal(oversized.json.code, "UPLOAD_SIZE_LIMIT_EXCEEDED");
    const deploymentsAfterOversize = await request("GET", "/deployments", { jar });
    const leakedOversize = (deploymentsAfterOversize.json.deployments ?? []).some(
      (item: { applicationName?: string }) =>
        item.applicationName === `oversize-${suffix}`,
    );
    assert.equal(leakedOversize, false);
    record("Upload size limit", "PASS", "rejected before persist");

    await pool.query(
      `UPDATE plans SET max_upload_bytes = 10485760 WHERE id = $1`,
      [`tiny-${suffix}`],
    );
    const storageBefore = await request("GET", "/account/usage", { jar });
    const storageUpload = await uploadZip(jar, zipPath, names[1]);
    assert.equal(
      storageUpload.status,
      403,
      JSON.stringify(storageUpload.json),
    );
    assert.equal(storageUpload.json.code, "STORAGE_LIMIT_EXCEEDED");
    const storageAfterReject = await request("GET", "/account/usage", { jar });
    assert.equal(
      storageAfterReject.json.usage.storageBytes,
      storageBefore.json.usage.storageBytes,
    );
    record("Storage limit", "PASS");

    await pool.query(
      `UPDATE plans SET max_total_storage_bytes = 1073741824 WHERE id = $1`,
      [`tiny-${suffix}`],
    );

    const usageBeforeDelete = await request("GET", "/account/usage", { jar });
    const deletedId = redeploy.json.deploymentId as string;
    const deleted = await request("DELETE", `/deploy/${deletedId}`, { jar });
    assert.ok(deleted.status === 200 || deleted.status === 204);
    const usageAfterDelete = await request("GET", "/account/usage", { jar });
    assert.ok(
      usageAfterDelete.json.usage.storageBytes <
        usageBeforeDelete.json.usage.storageBytes,
    );
    record(
      "Delete storage behavior",
      "PASS",
      `${usageBeforeDelete.json.usage.storageBytes} → ${usageAfterDelete.json.usage.storageBytes}`,
    );

    const usageBeforeStop = await request("GET", "/account/usage", { jar });
    await request("POST", `/deploy/${created[1].deploymentId}/stop`, { jar });
    await request("POST", `/deploy/${created[1].deploymentId}/restart`, { jar });
    const usageAfterStop = await request("GET", "/account/usage", { jar });
    assert.equal(
      usageAfterStop.json.usage.storageBytes,
      usageBeforeStop.json.usage.storageBytes,
    );
    record("Stop/restart accounting", "PASS", "storage unchanged");

    const jarB = new CookieJar();
    await request("POST", "/auth/signup", {
      body: {
        name: "Other User",
        email: `other-${suffix}@example.com`,
        password,
      },
      jar: jarB,
    });
    const usageB = await request("GET", "/account/usage", { jar: jarB });
    assert.equal(usageB.json.usage.projects, 0);
    assert.equal(usageB.json.usage.storageBytes, 0);
    record("User isolation", "PASS");

    await pool.query(`UPDATE users SET plan_id = 'free' WHERE id = $1`, [userId]);
    const raceJar = new CookieJar();
    await request("POST", "/auth/signup", {
      body: {
        name: "Race User",
        email: `race-${suffix}@example.com`,
        password,
      },
      jar: raceJar,
    });
    const seedA = await uploadZip(raceJar, zipPath, `race-a-${suffix}`);
    const seedB = await uploadZip(raceJar, zipPath, `race-b-${suffix}`);
    assert.equal(seedA.status, 201);
    assert.equal(seedB.status, 201);
    const [race1, race2] = await Promise.all([
      uploadZip(raceJar, zipPath, `race-c-${suffix}`),
      uploadZip(raceJar, zipPath, `race-d-${suffix}`),
    ]);
    const raceStatuses = [race1.status, race2.status].sort();
    assert.ok(raceStatuses.includes(201));
    assert.ok(raceStatuses.includes(403));
    const raceUsage = await request("GET", "/account/usage", { jar: raceJar });
    assert.ok(raceUsage.json.usage.projects <= 3);
    record(
      "Concurrent project test",
      "PASS",
      `final ${raceUsage.json.usage.projects} / 3`,
    );

    const zipBytes = (await fs.stat(zipPath)).size;
    const storageJar = new CookieJar();
    const storageUser = await request("POST", "/auth/signup", {
      body: {
        name: "Storage Race",
        email: `srace-${suffix}@example.com`,
        password,
      },
      jar: storageJar,
    });
    assert.equal(storageUser.status, 201);
    await pool.query(
      `
      INSERT INTO plans (
        id, key, display_name, max_projects,
        max_total_storage_bytes, max_upload_bytes
      ) VALUES ($1, $2, 'Race Storage', 20, $3, 10485760)
      ON CONFLICT (id) DO UPDATE SET
        max_total_storage_bytes = EXCLUDED.max_total_storage_bytes
      `,
      [`rstore-${suffix}`, `RSTORE-${suffix}`, zipBytes + 64],
    );
    await pool.query(`UPDATE users SET plan_id = $1 WHERE id = $2`, [
      `rstore-${suffix}`,
      storageUser.json.user.id,
    ]);
    const [store1, store2] = await Promise.all([
      uploadZip(storageJar, zipPath, `rstore-a-${suffix}`),
      uploadZip(storageJar, zipPath, `rstore-b-${suffix}`),
    ]);
    const storeOk = [store1, store2].filter((item) => item.status === 201);
    const storeBlocked = [store1, store2].filter((item) => item.status === 403);
    assert.ok(storeOk.length <= 1);
    assert.ok(storeBlocked.some((item) => item.json.code === "STORAGE_LIMIT_EXCEEDED"));
    record("Concurrent storage test", "PASS");

    const dashboardUsage = await request("GET", "/account/usage", { jar });
    assert.equal(dashboardUsage.status, 200);
    assert.ok(dashboardUsage.json.plan.displayName);
    assert.ok(typeof dashboardUsage.json.usage.projects === "number");
    record("Dashboard usage", "PASS", dashboardUsage.json.plan.displayName);

    const credsPath = path.join(os.tmpdir(), `publy-plan-creds-${suffix}.json`);
    const tsxCli = path.join(repoRoot, "backend", "node_modules", "tsx", "dist", "cli.mjs");
    const whoami = await runProcess(process.execPath, [tsxCli, cliEntry, "whoami"], {
      PUBLY_API_URL: apiUrl,
      PUBLY_SESSION_TOKEN: signup.json.token,
      PUBLY_CREDENTIALS_PATH: credsPath,
    });
    assert.match(whoami, /Plan User/i);
    const fixtureDir = await writeFixtureDir(`cli-${suffix}`);
    let cliQuotaOutput = "";
    try {
      await runProcess(
        process.execPath,
        [tsxCli, cliEntry, "publish", "--name", `cli-block-${suffix}`],
        {
          PUBLY_API_URL: apiUrl,
          PUBLY_SESSION_TOKEN: signup.json.token,
          PUBLY_CREDENTIALS_PATH: credsPath,
        },
        fixtureDir,
      );
    } catch (error) {
      cliQuotaOutput = error instanceof Error ? error.message : String(error);
    }
    assert.match(cliQuotaOutput, /Project limit reached/i);
    record("CLI quota handling", "PASS", "publish shows plan limit error");

    const engine = await uploadZip(jar, zipPath, names[2]);
    assert.equal(engine.status, 201);
    assert.ok(engine.json.analysis?.framework);
    assert.ok(engine.json.plan?.baseImage);
    record("Existing deployment engine", "PASS", "analyzer + planner still run");

    const share = await request("GET", `/projects/${created[0].projectId}`, { jar });
    const slug = share.json.project.shareSlug as string;
    const publicShare = await request("GET", `/share/${slug}`);
    assert.equal(publicShare.status, 200);
    record("Public app", "PASS", `/share/${slug}`);

    await stopBackend();
    await startBackend();
    const usageRestart = await request("GET", "/account/usage", { jar });
    assert.equal(usageRestart.status, 200);
    assert.ok(usageRestart.json.plan.key);
    const stillBlocked = await uploadZip(jar, zipPath, `after-restart-${suffix}`);
    assert.equal(stillBlocked.status, 403);
    assert.equal(stillBlocked.json.code, "PROJECT_LIMIT_EXCEEDED");
    record("Backend restart", "PASS", "plan + limits persist");

    await fs.rm(zipPath, { force: true }).catch(() => undefined);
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

async function writeFixtureDir(name: string): Promise<string> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "publy-plan-cli-"));
  await fs.writeFile(
    path.join(root, "package.json"),
    `${JSON.stringify({ name, private: true, scripts: { start: "node server.js" } }, null, 2)}\n`,
  );
  await fs.writeFile(
    path.join(root, "server.js"),
    `require("http").createServer((q,s)=>{s.end("ok")}).listen(process.env.PORT||3000,"0.0.0.0");\n`,
  );
  return root;
}

async function writeFixtureZip(name: string): Promise<string> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "publy-plan-app-"));
  await fs.writeFile(
    path.join(root, "package.json"),
    `${JSON.stringify({ name, private: true, scripts: { start: "node server.js" } }, null, 2)}\n`,
  );
  await fs.writeFile(
    path.join(root, "server.js"),
    `require("http").createServer((q,s)=>{s.end("ok")}).listen(process.env.PORT||3000,"0.0.0.0");\n`,
  );
  const zipPath = path.join(os.tmpdir(), `publy-plan-${path.basename(root)}.zip`);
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
  cwd?: string,
): Promise<string> {
  const child = spawn(command, args, {
    cwd,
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
    throw new Error("Plan/quota checks failed");
  }
}

main().catch(async (error: unknown) => {
  console.error(error);
  await stopBackend().catch(() => undefined);
  process.exitCode = 1;
});
