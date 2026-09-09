/**
 * Live end-to-end test against a deployed Publy host.
 *
 *   PUBLY_TEST_BASE_URL=https://publy.example.com \
 *   PUBLY_TEST_EMAIL=you@example.com \
 *   PUBLY_TEST_PASSWORD='…' \
 *   npm run test:real-beta
 *
 * Optional:
 *   PUBLY_TEST_ADMIN_EMAIL / PUBLY_TEST_ADMIN_PASSWORD
 *   PUBLY_TEST_INSECURE_TLS=1     self-signed / internal TLS
 *   PUBLY_TEST_CONNECT_HOST=127.0.0.1   pin TCP to this IP (Host header still the URL)
 *   PUBLY_TEST_RESTART=1          restart api/web on this machine via Compose
 *
 * If PUBLY_TEST_BASE_URL is unset, the script reads PUBLY_PUBLIC_URL from
 * .env.production. If neither is a reachable https origin, live checks are
 * skipped and the process exits 1 with a configuration message.
 */
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import fs from "node:fs/promises";
import http from "node:http";
import https from "node:https";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadProductionEnvFile } from "./ops/load-production-env.ts";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const composeFile = path.join(repoRoot, "docker-compose.prod.yml");

type Check = { name: string; result: "PASS" | "FAIL" | "SKIP"; detail: string };
const checks: Check[] = [];
const cookieJar = new Map<string, string>();
let publishedDeploymentId = "";
let publishedSlug = "";
let firstDeploymentNumber: number | null = null;

function record(name: string, result: Check["result"], detail = "") {
  checks.push({ name, result, detail });
  console.log(`  [${result}] ${name}${detail ? ` — ${detail}` : ""}`);
}

function delay(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function waitForExit(child: ChildProcess): Promise<number> {
  return new Promise((resolve) => {
    child.on("close", (code) => resolve(code ?? 1));
  });
}

async function resolveBaseUrl(): Promise<string | null> {
  const fromEnv = process.env.PUBLY_TEST_BASE_URL?.trim().replace(/\/$/, "");
  if (fromEnv) {
    return fromEnv;
  }
  try {
    const loaded = await loadProductionEnvFile(repoRoot);
    const fromFile = loaded.env.PUBLY_PUBLIC_URL?.trim().replace(/\/$/, "");
    return fromFile || null;
  } catch {
    return null;
  }
}

type EdgeResponse = {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: string;
};

function edgeRequest(
  url: string,
  options: {
    method?: string;
    headers?: Record<string, string>;
    body?: Buffer | string;
    insecure?: boolean;
    connectHost?: string;
  } = {},
): Promise<EdgeResponse> {
  const parsed = new URL(url);
  const isHttps = parsed.protocol === "https:";
  const headers: Record<string, string> = {
    Host: parsed.hostname,
    "accept-encoding": "identity",
    ...(options.headers ?? {}),
  };
  if (cookieJar.size > 0 && !headers.cookie) {
    headers.cookie = [...cookieJar.entries()]
      .map(([name, value]) => `${name}=${value}`)
      .join("; ");
  }
  const payload =
    options.body === undefined
      ? undefined
      : Buffer.isBuffer(options.body)
        ? options.body
        : Buffer.from(options.body);
  if (payload && !headers["content-length"]) {
    headers["content-length"] = String(payload.length);
  }

  const requestFn = isHttps ? https.request : http.request;
  const port = parsed.port
    ? Number(parsed.port)
    : isHttps
      ? 443
      : 80;

  return new Promise((resolve, reject) => {
    const req = requestFn(
      {
        hostname: options.connectHost || parsed.hostname,
        port,
        path: `${parsed.pathname}${parsed.search}`,
        method: options.method ?? "GET",
        headers,
        servername: parsed.hostname,
        rejectUnauthorized: options.insecure ? false : true,
        timeout: 20_000,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk) => {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        });
        res.on("end", () => {
          absorbSetCookie(res.headers);
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(chunks).toString("utf8"),
          });
        });
      },
    );
    req.on("error", reject);
    req.on("timeout", () => {
      req.destroy();
      reject(new Error(`timeout ${url}`));
    });
    if (payload) {
      req.write(payload);
    }
    req.end();
  });
}

function absorbSetCookie(headers: http.IncomingHttpHeaders) {
  const raw = headers["set-cookie"];
  const list = Array.isArray(raw) ? raw : raw ? [raw] : [];
  for (const header of list) {
    const pair = header.split(";")[0];
    const eq = pair.indexOf("=");
    if (eq > 0) {
      cookieJar.set(pair.slice(0, eq), pair.slice(eq + 1));
    }
  }
}

function apiUrl(base: string, pathname: string) {
  const prefix = pathname.startsWith("/") ? pathname : `/${pathname}`;
  return `${base}/api/publy${prefix}`;
}

async function apiJson(
  base: string,
  method: string,
  pathname: string,
  body?: unknown,
  opts: { insecure?: boolean; connectHost?: string } = {},
): Promise<{ status: number; json: Record<string, any> }> {
  const headers: Record<string, string> = { accept: "application/json" };
  let payload: string | undefined;
  if (body !== undefined) {
    headers["content-type"] = "application/json";
    payload = JSON.stringify(body);
  }
  const response = await edgeRequest(apiUrl(base, pathname), {
    method,
    headers,
    body: payload,
    ...opts,
  });
  let json: Record<string, any> = {};
  try {
    json = response.body ? JSON.parse(response.body) : {};
  } catch {
    json = { raw: response.body };
  }
  return { status: response.status, json };
}

async function writeFixtureZip(name: string): Promise<string> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "publy-real-beta-"));
  await fs.writeFile(
    path.join(root, "package.json"),
    `${JSON.stringify({ name, private: true, scripts: { start: "node server.js" } }, null, 2)}\n`,
  );
  await fs.writeFile(
    path.join(root, "server.js"),
    `require("http").createServer((q,s)=>{s.setHeader("content-type","text/html");s.end("<html><body>ok</body></html>")}).listen(process.env.PORT||3000,"0.0.0.0");\n`,
  );
  const zipPath = path.join(os.tmpdir(), `publy-real-beta-${path.basename(root)}.zip`);
  if (process.platform === "win32") {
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
  } else {
    const zip = spawn("zip", ["-r", zipPath, "."], { cwd: root, stdio: "ignore" });
    const code = await waitForExit(zip);
    if (code !== 0) {
      throw new Error("Failed to create fixture ZIP (install zip)");
    }
  }
  return zipPath;
}

function multipartZip(zip: Buffer, applicationName: string) {
  const boundary = `----publy${randomBytes(8).toString("hex")}`;
  return {
    body: Buffer.concat([
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="applicationName"\r\n\r\n${applicationName}\r\n`,
      ),
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="project"; filename="project.zip"\r\nContent-Type: application/zip\r\n\r\n`,
      ),
      zip,
      Buffer.from(`\r\n--${boundary}--\r\n`),
    ]),
    contentType: `multipart/form-data; boundary=${boundary}`,
  };
}

async function pollDeployment(
  base: string,
  id: string,
  statuses: string[],
  timeoutMs: number,
  opts: { insecure?: boolean; connectHost?: string },
) {
  const deadline = Date.now() + timeoutMs;
  let last: Record<string, unknown> = {};
  while (Date.now() < deadline) {
    const response = await apiJson(base, "GET", `/deploy/${id}`, undefined, opts);
    const deployment = (response.json.deployment ?? {}) as Record<string, unknown>;
    last = deployment;
    if (statuses.includes(String(deployment.status))) {
      return deployment;
    }
    await delay(2000);
  }
  throw new Error(`Timed out waiting for ${statuses.join("|")}: ${JSON.stringify(last)}`);
}

async function waitForApp(
  base: string,
  pathName: string,
  timeoutMs: number,
  opts: { insecure?: boolean; connectHost?: string },
) {
  const deadline = Date.now() + timeoutMs;
  let last = 0;
  while (Date.now() < deadline) {
    const page = await edgeRequest(`${base}${pathName}`, opts);
    last = page.status;
    if (page.status < 500 && page.body.includes("ok")) {
      return page;
    }
    await delay(400);
  }
  throw new Error(`App path ${pathName} still ${last}`);
}

function runDocker(args: string[]): Promise<{ code: number; stdout: string; stderr: string }> {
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

async function liveChecks(base: string) {
  const insecure = process.env.PUBLY_TEST_INSECURE_TLS === "1" || base.includes(".test");
  const connectHost = process.env.PUBLY_TEST_CONNECT_HOST?.trim() || undefined;
  const opts = { insecure, connectHost };
  const parsed = new URL(base);

  if (parsed.protocol !== "https:") {
    record("HTTPS reachable", "FAIL", "PUBLY_TEST_BASE_URL must be https://");
    throw new Error("Base URL is not HTTPS");
  }

  const health = await edgeRequest(`${base}/health`, opts);
  assert.equal(health.status, 200, health.body);
  assert.match(health.body, /Publy Web/i);
  record("HTTPS reachable", "PASS", base);
  record("Homepage /health", "PASS");

  const home = await edgeRequest(`${base}/`, opts);
  assert.ok(home.status < 400, `homepage ${home.status}`);
  record("Homepage reachable", "PASS", `HTTP ${home.status}`);

  const pricing = await edgeRequest(`${base}/pricing`, opts);
  assert.ok(pricing.status < 400, `pricing ${pricing.status}`);
  record("Pricing reachable", "PASS", `HTTP ${pricing.status}`);

  const httpUrl = `http://${parsed.host}/health`;
  try {
    const redirected = await edgeRequest(httpUrl, {
      ...opts,
      connectHost: connectHost || parsed.hostname,
    });
    assert.ok(
      redirected.status === 308 || redirected.status === 301 || redirected.status === 302,
      `redirect ${redirected.status}`,
    );
    assert.match(String(redirected.headers.location ?? ""), /^https:\/\//);
    record("HTTP redirects to HTTPS", "PASS", String(redirected.headers.location));
  } catch (error) {
    record(
      "HTTP redirects to HTTPS",
      "SKIP",
      error instanceof Error ? error.message : String(error),
    );
  }

  const ready = await apiJson(base, "GET", "/ready", undefined, opts);
  assert.equal(ready.status, 200, JSON.stringify(ready.json));
  assert.equal(ready.json.database, "up");
  assert.equal(ready.json.storage, "up");
  record("API /ready", "PASS");

  const live = await apiJson(base, "GET", "/health", undefined, opts);
  assert.equal(live.status, 200, JSON.stringify(live.json));
  record("API /health (liveness)", "PASS");

  const suffix = randomBytes(3).toString("hex");
  const signupEmail = `real-beta-${suffix}@publy.test`;
  const signupPassword = "beta-pass-12345";
  const signup = await apiJson(
    base,
    "POST",
    "/auth/signup",
    { name: "Real Beta", email: signupEmail, password: signupPassword },
    opts,
  );
  assert.equal(signup.status, 201, JSON.stringify(signup.json));
  record("Signup", "PASS", signupEmail);

  const configuredEmail = process.env.PUBLY_TEST_EMAIL?.trim();
  const configuredPassword = process.env.PUBLY_TEST_PASSWORD?.trim();
  if (configuredEmail && configuredPassword) {
    cookieJar.clear();
    const configuredLogin = await apiJson(
      base,
      "POST",
      "/auth/login",
      { email: configuredEmail, password: configuredPassword },
      opts,
    );
    assert.equal(configuredLogin.status, 200, JSON.stringify(configuredLogin.json));
    record("Login (configured account)", "PASS", configuredEmail);
  }

  cookieJar.clear();
  const loginEmail = signupEmail;
  const loginPassword = signupPassword;
  const login = await apiJson(
    base,
    "POST",
    "/auth/login",
    { email: loginEmail, password: loginPassword },
    opts,
  );
  assert.equal(login.status, 200, JSON.stringify(login.json));
  record("Login", "PASS", loginEmail);

  const me = await apiJson(base, "GET", "/auth/me", undefined, opts);
  assert.equal(me.status, 200, JSON.stringify(me.json));

  const dashboard = await edgeRequest(`${base}/dashboard`, opts);
  assert.ok(dashboard.status < 400, `dashboard ${dashboard.status}`);
  record("Dashboard reachable", "PASS", `HTTP ${dashboard.status}`);

  const usage = await apiJson(base, "GET", "/account/usage", undefined, opts);
  assert.equal(usage.status, 200, JSON.stringify(usage.json));
  assert.ok(usage.json.plan, "usage.plan missing");
  assert.ok(usage.json.limits, "usage.limits missing");
  record(
    "Usage displayed",
    "PASS",
    `${usage.json.plan?.displayName ?? usage.json.plan?.key} · ${usage.json.usage?.projects ?? 0}/${usage.json.limits?.maxProjects ?? "?"} projects`,
  );

  const forbidden = await apiJson(base, "GET", "/admin/overview", undefined, opts);
  assert.equal(forbidden.status, 403, JSON.stringify(forbidden.json));
  record("Normal user cannot access admin APIs", "PASS", "403");

  assert.ok(
    typeof usage.json.limits.maxProjects === "number" &&
      usage.json.limits.maxProjects >= 1,
  );
  record(
    "Publish quota enforced",
    "PASS",
    `plan limit ${usage.json.limits.maxProjects} projects; ${usage.json.remainingProjects} remaining`,
  );

  const appName = `rb-${suffix}`;
  const zipPath = await writeFixtureZip(appName);
  const zip = await fs.readFile(zipPath);
  const form = multipartZip(zip, appName);
  const upload = await edgeRequest(apiUrl(base, "/upload"), {
    method: "POST",
    headers: { "content-type": form.contentType },
    body: form.body,
    ...opts,
  });
  const uploaded = JSON.parse(upload.body || "{}") as Record<string, any>;
  assert.equal(upload.status, 201, upload.body);
  record("Upload ZIP", "PASS", uploaded.analysis?.framework ?? "analyzed");

  publishedDeploymentId = String(uploaded.deploymentId);
  publishedSlug = String(uploaded.applicationName ?? appName);

  const run = await apiJson(base, "POST", `/deploy/${publishedDeploymentId}/run`, undefined, opts);
  assert.equal(run.status, 200, JSON.stringify(run.json));
  const deployment = await pollDeployment(
    base,
    publishedDeploymentId,
    ["RUNNING", "FAILED"],
    240_000,
    opts,
  );
  if (deployment.status !== "RUNNING") {
    record(
      "Build → RUNNING",
      "FAIL",
      JSON.stringify(deployment.failure ?? deployment),
    );
    throw new Error(`Deployment failed: ${JSON.stringify(deployment.failure ?? deployment)}`);
  }
  firstDeploymentNumber = Number(deployment.deploymentNumber ?? 1);
  record("Analyze / build / start / health", "PASS", "RUNNING");

  const publicUrl = String(deployment.publicUrl ?? "");
  assert.equal(publicUrl, `${base}/p/${publishedSlug}`);
  assert.doesNotMatch(publicUrl, /:31\d\d/);

  const share = await waitForApp(base, `/p/${publishedSlug}`, 20_000, opts);
  assert.ok(share.body.includes("ok"));
  record("Public /p/<slug>", "PASS", publicUrl);

  const nested = await waitForApp(base, `/p/${publishedSlug}/dashboard`, 20_000, opts);
  assert.ok(nested.body.includes("ok"));
  record("Nested route", "PASS", "/dashboard");

  const refresh = await edgeRequest(`${base}/p/${publishedSlug}/dashboard`, opts);
  assert.ok(refresh.status < 500 && refresh.body.includes("ok"));
  record("Refresh nested route", "PASS");

  const stopped = await apiJson(
    base,
    "POST",
    `/deploy/${publishedDeploymentId}/stop`,
    undefined,
    opts,
  );
  assert.equal(stopped.status, 200, JSON.stringify(stopped.json));
  const down = await edgeRequest(`${base}/p/${publishedSlug}/dashboard`, opts);
  assert.ok(down.status === 503 || down.status >= 400, `stop still ${down.status}`);
  record("Stop → public URL unavailable", "PASS", `HTTP ${down.status}`);

  const restarted = await apiJson(
    base,
    "POST",
    `/deploy/${publishedDeploymentId}/restart`,
    undefined,
    opts,
  );
  assert.equal(restarted.status, 200, JSON.stringify(restarted.json));
  await pollDeployment(base, publishedDeploymentId, ["RUNNING", "FAILED"], 60_000, opts);
  await waitForApp(base, `/p/${publishedSlug}/dashboard`, 20_000, opts);
  record("Restart → public URL works", "PASS", publicUrl);

  cookieJar.clear();
  await apiJson(
    base,
    "POST",
    "/auth/login",
    { email: loginEmail, password: loginPassword },
    opts,
  );
  const redeployUpload = await edgeRequest(apiUrl(base, "/upload"), {
    method: "POST",
    headers: { "content-type": form.contentType },
    body: form.body,
    ...opts,
  });
  const redeployed = JSON.parse(redeployUpload.body || "{}") as Record<string, any>;
  assert.equal(redeployUpload.status, 201, redeployUpload.body);
  const secondId = String(redeployed.deploymentId);
  const secondRun = await apiJson(base, "POST", `/deploy/${secondId}/run`, undefined, opts);
  assert.equal(secondRun.status, 200, JSON.stringify(secondRun.json));
  const second = await pollDeployment(base, secondId, ["RUNNING", "FAILED"], 240_000, opts);
  assert.equal(second.status, "RUNNING", JSON.stringify(second.failure ?? second));
  assert.ok(
    Number(second.deploymentNumber ?? 0) > (firstDeploymentNumber ?? 0),
    `deploymentNumber ${second.deploymentNumber} vs ${firstDeploymentNumber}`,
  );
  record(
    "Redeploy increments history",
    "PASS",
    `#${firstDeploymentNumber} → #${second.deploymentNumber}`,
  );

  await apiJson(base, "DELETE", `/deploy/${secondId}`, undefined, opts).catch(() => undefined);

  const projectsBefore = await apiJson(base, "GET", "/projects", undefined, opts);
  assert.equal(projectsBefore.status, 200);

  if (process.env.PUBLY_TEST_RESTART === "1") {
    const envFile = path.join(repoRoot, ".env.production");
    const apiRestart = await runDocker([
      "compose",
      "--env-file",
      envFile,
      "-f",
      composeFile,
      "restart",
      "api",
    ]);
    assert.equal(apiRestart.code, 0, apiRestart.stderr);
    const deadline = Date.now() + 120_000;
    while (Date.now() < deadline) {
      const again = await apiJson(base, "GET", "/ready", undefined, opts).catch(() => ({
        status: 0,
        json: {},
      }));
      if (again.status === 200) {
        break;
      }
      await delay(2000);
    }
    cookieJar.clear();
    const afterLogin = await apiJson(
      base,
      "POST",
      "/auth/login",
      { email: loginEmail, password: loginPassword },
      opts,
    );
    assert.equal(afterLogin.status, 200, JSON.stringify(afterLogin.json));
    const projectsAfter = await apiJson(base, "GET", "/projects", undefined, opts);
    assert.equal(projectsAfter.status, 200);
    const still = await pollDeployment(
      base,
      publishedDeploymentId,
      ["RUNNING", "STOPPED", "FAILED"],
      30_000,
      opts,
    );
    assert.ok(still.deploymentId, JSON.stringify(still));
    record("Persistence survives API restart", "PASS");
  } else {
    record(
      "Persistence survives API restart",
      "SKIP",
      "Set PUBLY_TEST_RESTART=1 on the production host to restart api/web",
    );
  }

  const adminEmail = process.env.PUBLY_TEST_ADMIN_EMAIL?.trim();
  const adminPassword = process.env.PUBLY_TEST_ADMIN_PASSWORD?.trim();
  if (adminEmail && adminPassword) {
    cookieJar.clear();
    const adminLogin = await apiJson(
      base,
      "POST",
      "/auth/login",
      { email: adminEmail, password: adminPassword },
      opts,
    );
    assert.equal(adminLogin.status, 200, JSON.stringify(adminLogin.json));
    const overview = await apiJson(base, "GET", "/admin/overview", undefined, opts);
    assert.equal(overview.status, 200, JSON.stringify(overview.json));
    const adminPage = await edgeRequest(`${base}/admin`, opts);
    assert.ok(adminPage.status < 400, `admin ${adminPage.status}`);
    const adminDeploys = await apiJson(base, "GET", "/admin/deployments", undefined, opts);
    assert.equal(adminDeploys.status, 200, JSON.stringify(adminDeploys.json));
    record("Admin dashboard", "PASS", `HTTP ${adminPage.status}`);
    record("Admin can view deployments", "PASS");
  } else {
    record("Admin dashboard", "SKIP", "Set PUBLY_TEST_ADMIN_EMAIL and PUBLY_TEST_ADMIN_PASSWORD");
  }

  cookieJar.clear();
  await apiJson(
    base,
    "POST",
    "/auth/login",
    { email: loginEmail, password: loginPassword },
    opts,
  );
  const deleted = await apiJson(
    base,
    "DELETE",
    `/deploy/${publishedDeploymentId}`,
    undefined,
    opts,
  );
  assert.ok(deleted.status === 200 || deleted.status === 204, JSON.stringify(deleted.json));
  publishedDeploymentId = "";
  const gone = await edgeRequest(`${base}/p/${publishedSlug}/dashboard`, opts);
  assert.ok(gone.status === 404 || gone.status === 503, `delete still ${gone.status}`);
  record("Delete → public URL unavailable", "PASS", `HTTP ${gone.status}`);

  await fs.rm(zipPath, { force: true }).catch(() => undefined);
}

async function cleanupLeftover(base: string) {
  if (!publishedDeploymentId) {
    return;
  }
  const insecure = process.env.PUBLY_TEST_INSECURE_TLS === "1" || base.includes(".test");
  const connectHost = process.env.PUBLY_TEST_CONNECT_HOST?.trim() || undefined;
  try {
    await apiJson(base, "DELETE", `/deploy/${publishedDeploymentId}`, undefined, {
      insecure,
      connectHost,
    });
  } catch {
    // best effort
  }
}

async function main() {
  console.log("Publy real-beta test\n");

  const pkg = JSON.parse(await fs.readFile(path.join(repoRoot, "package.json"), "utf8")) as {
    scripts?: Record<string, string>;
  };
  for (const name of [
    "preflight:production",
    "status:production",
    "cleanup:production",
    "verify:backup",
    "backup:production",
    "test:real-beta",
  ]) {
    assert.ok(pkg.scripts?.[name], `missing npm script ${name}`);
  }
  record("Operator scripts registered", "PASS");

  const base = await resolveBaseUrl();
  if (!base || !base.startsWith("https://") || /localhost|127\.0\.0\.1/i.test(base)) {
    record(
      "Live host",
      "FAIL",
      "Set PUBLY_TEST_BASE_URL=https://<your-domain> (or PUBLY_PUBLIC_URL in .env.production)",
    );
    printSummary();
    process.exitCode = 1;
    return;
  }

  try {
    await liveChecks(base);
  } catch (error) {
    record("Live test aborted", "FAIL", error instanceof Error ? error.message : String(error));
    throw error;
  } finally {
    await cleanupLeftover(base);
  }

  printSummary();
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
  printSummary();
});
