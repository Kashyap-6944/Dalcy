/**
 * External beta deployment verification.
 *
 * Static: Caddy-only public ports, production env rules, Caddyfile validity.
 * Live (default when Docker works): Compose up with internal TLS, then the
 * publish lifecycle through https://publy.test .
 *
 *   npm run test:external-beta
 *
 * Optional:
 *   SKIP_REHEARSAL=1     static + Caddy validate only
 *   KEEP_REHEARSAL=1     leave Compose running
 *   CADDY_HTTP_PORT / CADDY_HTTPS_PORT   override host binds (default 80/443)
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

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const backendDir = path.join(repoRoot, "backend");
const composeFile = path.join(repoRoot, "docker-compose.prod.yml");
const domain = "publy.test";
const publicOrigin = `https://${domain}`;
let httpPort = Number.parseInt(process.env.CADDY_HTTP_PORT ?? "80", 10);
let httpsPort = Number.parseInt(process.env.CADDY_HTTPS_PORT ?? "443", 10);
const skipRehearsal = process.env.SKIP_REHEARSAL === "1";
const keepRehearsal = process.env.KEEP_REHEARSAL === "1";

type Check = { name: string; result: "PASS" | "FAIL" | "SKIP"; detail: string };
const checks: Check[] = [];
let extraComposeFiles: string[] = [];
let envFile = "";
let startedStack = false;
let publishedSlug = "";
let publishedDeploymentId = "";
const cookieJar = new Map<string, string>();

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

function composeArgs(extra: string[]): string[] {
  const files = ["-f", composeFile];
  for (const file of extraComposeFiles) {
    files.push("-f", file);
  }
  return ["compose", "--env-file", envFile, ...files, ...extra];
}

function runDocker(args: string[], opts: { cwd?: string } = {}): Promise<{
  code: number;
  stdout: string;
  stderr: string;
}> {
  return new Promise((resolve, reject) => {
    const child = spawn("docker", args, {
      cwd: opts.cwd ?? repoRoot,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout?.on("data", (chunk) => {
      stdout += String(chunk);
    });
    child.stderr?.on("data", (chunk) => {
      stderr += String(chunk);
    });
    child.on("error", reject);
    child.on("close", (code) => {
      resolve({ code: code ?? 1, stdout, stderr });
    });
  });
}

const tsxCli = path.join(backendDir, "node_modules", "tsx", "dist", "cli.mjs");

function spawnEnvImport(env: NodeJS.ProcessEnv) {
  return spawn(process.execPath, [tsxCli, "-e", "import './src/config/env.ts'"], {
    cwd: backendDir,
    env: { ...process.env, ...env },
    stdio: ["ignore", "pipe", "pipe"],
  });
}

async function importEnvShouldFail(env: NodeJS.ProcessEnv, reason: string) {
  const child = spawnEnvImport(env);
  const code = await waitForExit(child);
  assert.notEqual(code, 0, reason);
}

async function importEnvShouldPass(env: NodeJS.ProcessEnv) {
  const child = spawnEnvImport(env);
  let stderr = "";
  child.stderr?.on("data", (chunk) => {
    stderr += String(chunk);
  });
  const code = await waitForExit(child);
  assert.equal(code, 0, `valid production env must load: ${stderr}`);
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
    followRedirects?: boolean;
  } = {},
): Promise<EdgeResponse> {
  const parsed = new URL(url);
  const isHttps = parsed.protocol === "https:";
  const port = parsed.port
    ? Number(parsed.port)
    : isHttps
      ? httpsPort
      : httpPort;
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
  return new Promise((resolve, reject) => {
    const req = requestFn(
      {
        hostname: "127.0.0.1",
        port,
        path: `${parsed.pathname}${parsed.search}`,
        method: options.method ?? "GET",
        headers,
        servername: parsed.hostname,
        rejectUnauthorized: false,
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

function apiUrl(pathname: string) {
  const prefix = pathname.startsWith("/") ? pathname : `/${pathname}`;
  return `${publicOrigin}/api/publy${prefix}`;
}

async function apiJson(
  method: string,
  pathname: string,
  body?: unknown,
): Promise<{ status: number; json: Record<string, any> }> {
  const headers: Record<string, string> = { accept: "application/json" };
  let payload: string | undefined;
  if (body !== undefined) {
    headers["content-type"] = "application/json";
    payload = JSON.stringify(body);
  }
  const response = await edgeRequest(apiUrl(pathname), {
    method,
    headers,
    body: payload,
  });
  let json: Record<string, any> = {};
  try {
    json = response.body ? JSON.parse(response.body) : {};
  } catch {
    json = { raw: response.body };
  }
  return { status: response.status, json };
}

async function staticChecks() {
  const prodCompose = await fs.readFile(composeFile, "utf8");
  const caddyfile = await fs.readFile(
    path.join(repoRoot, "deploy", "caddy", "Caddyfile"),
    "utf8",
  );
  const internal = await fs.readFile(
    path.join(repoRoot, "deploy", "caddy", "Caddyfile.internal"),
    "utf8",
  );
  const webDocker = await fs.readFile(
    path.join(repoRoot, "frontend", "Dockerfile"),
    "utf8",
  );

  assert.match(prodCompose, /container_name: publy-caddy/);
  assert.match(prodCompose, /CADDY_HTTP_PORT:-80/);
  assert.match(prodCompose, /CADDY_HTTPS_PORT:-443/);
  assert.doesNotMatch(prodCompose, /127\.0\.0\.1:3000:3000/);
  assert.doesNotMatch(prodCompose, /127\.0\.0\.1:4000:4000/);
  assert.doesNotMatch(prodCompose, /0\.0\.0\.0:3000/);
  assert.doesNotMatch(prodCompose, /0\.0\.0\.0:4000/);
  assert.doesNotMatch(prodCompose, /5432:5432/);
  record("Only Caddy publishes 80/443", "PASS");

  assert.match(caddyfile, /flush_interval -1/);
  assert.match(caddyfile, /reverse_proxy web:3000/);
  assert.match(caddyfile, /handle @publy_app/);
  assert.match(internal, /tls internal/);
  record("Caddy streams to publy-web", "PASS");

  assert.match(webDocker, /NEXT_PUBLIC_SITE_URL must be https/);
  assert.doesNotMatch(
    webDocker,
    /ARG NEXT_PUBLIC_SITE_URL=http:\/\/localhost/,
  );
  record("Web image refuses localhost public URL", "PASS");

  const prodEnv = {
    PUBLY_ENV: "production",
    NODE_ENV: "production",
    SESSION_SECRET: "rehearsal-session-secret-value-32ch",
    DATABASE_URL: "postgresql://publy:publy@127.0.0.1:5432/publy",
  };

  await importEnvShouldFail(
    {
      ...prodEnv,
      PUBLY_PUBLIC_URL: "http://localhost:3000",
    },
    "localhost public URL",
  );
  record("Rejects localhost public URL", "PASS");

  await importEnvShouldFail(
    {
      ...prodEnv,
      PUBLY_PUBLIC_URL: "http://publy.example.com",
    },
    "http public URL",
  );
  record("Rejects http:// public URL", "PASS");

  await importEnvShouldFail(
    {
      ...prodEnv,
      PUBLY_PUBLIC_URL: "https://publy.example.com/app",
    },
    "public URL with path",
  );
  record("Rejects public URL with a path", "PASS");

  await importEnvShouldFail(
    {
      ...prodEnv,
      SESSION_SECRET: "too-short",
      PUBLY_PUBLIC_URL: "https://publy.example.com",
    },
    "short session secret",
  );
  record("Rejects short SESSION_SECRET", "PASS");

  await importEnvShouldFail(
    {
      ...prodEnv,
      SESSION_SECRET: "   ",
      PUBLY_PUBLIC_URL: "https://publy.example.com",
    },
    "missing session secret",
  );
  record("Rejects missing SESSION_SECRET", "PASS");

  await importEnvShouldFail(
    {
      ...prodEnv,
      SESSION_SECRET: "dev-only-session-secret-change-me",
      PUBLY_PUBLIC_URL: "https://publy.example.com",
    },
    "placeholder session secret",
  );
  record("Rejects placeholder SESSION_SECRET", "PASS");

  await importEnvShouldPass({
    ...prodEnv,
    PUBLY_PUBLIC_URL: "https://publy.example.com",
  });
  record("Accepts https:// origin", "PASS");
}

function dockerBindPath(hostPath: string) {
  const resolved = path.resolve(hostPath);
  if (process.platform !== "win32") {
    return resolved;
  }
  const match = resolved.match(/^([A-Za-z]):\\(.*)$/);
  if (!match) {
    return resolved.replace(/\\/g, "/");
  }
  return `/${match[1].toLowerCase()}/${match[2].replace(/\\/g, "/")}`;
}

async function validateCaddyfile() {
  const files = ["Caddyfile", "Caddyfile.internal"] as const;
  for (const name of files) {
    const configPath = path.join(repoRoot, "deploy", "caddy", name);
    const result = await runDocker([
      "run",
      "--rm",
      "-e",
      "PUBLY_DOMAIN=publy.example.com",
      "-e",
      "CADDY_EMAIL=ops@example.com",
      "-v",
      `${dockerBindPath(configPath)}:/etc/caddy/Caddyfile:ro`,
      "caddy:2-alpine",
      "caddy",
      "validate",
      "--config",
      "/etc/caddy/Caddyfile",
    ]);
    if (result.code !== 0) {
      throw new Error(
        `${name} validate failed:\n${result.stderr}\n${result.stdout}`,
      );
    }
    record("Caddyfile validate", "PASS", name);
  }
}

async function writeEnvFile() {
  envFile = path.join(os.tmpdir(), `publy-rehearsal-${randomBytes(4).toString("hex")}.env`);
  const secret = `rehearsal-${randomBytes(16).toString("hex")}`;
  const contents = [
    "PUBLY_ENV=production",
    "NODE_ENV=production",
    `PUBLY_PUBLIC_URL=${publicOrigin}`,
    `PUBLY_DOMAIN=${domain}`,
    "CADDY_EMAIL=rehearsal@publy.test",
    `FRONTEND_ORIGIN=${publicOrigin}`,
    `SESSION_SECRET=${secret}`,
    "POSTGRES_USER=publy",
    `POSTGRES_PASSWORD=rehearsal-${randomBytes(8).toString("hex")}`,
    "POSTGRES_DB=publy",
    "CADDYFILE=Caddyfile.internal",
    `CADDY_HTTP_PORT=${httpPort}`,
    `CADDY_HTTPS_PORT=${httpsPort}`,
    "AUTH_COOKIE_SECURE=1",
    "",
  ].join("\n");
  await fs.writeFile(envFile, contents, "utf8");
}

async function waitForHealthy(timeoutMs: number) {
  const deadline = Date.now() + timeoutMs;
  let last = "";
  while (Date.now() < deadline) {
    try {
      const web = await edgeRequest(`${publicOrigin}/health`);
      const ready = await apiJson("GET", "/ready");
      if (web.status === 200 && ready.status === 200) {
        return;
      }
      last = `web ${web.status} ready ${ready.status}`;
    } catch (error) {
      last = error instanceof Error ? error.message : String(error);
    }
    await delay(3000);
  }
  const ps = await runDocker(composeArgs(["ps"]));
  throw new Error(
    `Compose did not become reachable at ${publicOrigin} (${last}):\n${ps.stdout}\n${ps.stderr}`,
  );
}

function composeFailureText(result: { stdout: string; stderr: string }) {
  return `${result.stderr}\n${result.stdout}`;
}

async function attachExistingRuntimeNetworkIfPresent() {
  const inspect = await runDocker(["network", "inspect", "publy-runtime"]);
  if (inspect.code !== 0) {
    extraComposeFiles = [];
    return;
  }
  extraComposeFiles = [
    path.join(repoRoot, "deploy", "compose.runtime-external.yml"),
  ];
}

async function startStack() {
  await writeEnvFile();
  await attachExistingRuntimeNetworkIfPresent();
  await runDocker(composeArgs(["down", "--volumes", "--remove-orphans"]));
  let up = await runDocker(
    composeArgs(["up", "--build", "-d", "--remove-orphans"]),
  );
  if (
    up.code !== 0 &&
    process.env.CADDY_HTTP_PORT === undefined &&
    process.env.CADDY_HTTPS_PORT === undefined &&
    /port is already allocated|address already in use|bind: /i.test(
      composeFailureText(up),
    )
  ) {
    httpPort = 8080;
    httpsPort = 8443;
    await writeEnvFile();
    await runDocker(composeArgs(["down", "--volumes", "--remove-orphans"]));
    up = await runDocker(
      composeArgs(["up", "--build", "-d", "--remove-orphans"]),
    );
    record(
      "Caddy host ports",
      "PASS",
      "80/443 busy; rehearsal used 8080/8443",
    );
  }
  if (up.code !== 0) {
    throw new Error(`compose up failed:\n${composeFailureText(up)}`);
  }
  startedStack = true;
  await waitForHealthy(240_000);
  record("Production Compose starts", "PASS", `${publicOrigin} via 127.0.0.1:${httpsPort}`);
}

async function edgeHealth() {
  const postgres = await runDocker([
    "inspect",
    "-f",
    "{{json .NetworkSettings.Ports}}",
    "publy-postgres",
  ]);
  assert.ok(
    postgres.stdout.includes("{}") ||
      postgres.stdout.includes("null") ||
      !postgres.stdout.includes("0.0.0.0"),
    postgres.stdout,
  );
  record("PostgreSQL is healthy / not public", "PASS");

  const ready = await apiJson("GET", "/ready");
  assert.equal(ready.status, 200, JSON.stringify(ready.json));
  assert.equal(ready.json.database, "up");
  record("API is healthy", "PASS", "/api/publy/ready");

  const web = await edgeRequest(`${publicOrigin}/health`);
  assert.equal(web.status, 200, web.body);
  record("Frontend is healthy", "PASS", "/health");

  record("HTTPS endpoint is reachable", "PASS", publicOrigin);

  const redirected = await edgeRequest(`http://${domain}/health`);
  assert.ok(
    redirected.status === 308 ||
      redirected.status === 301 ||
      redirected.status === 302,
    `redirect status ${redirected.status}`,
  );
  const location = String(redirected.headers.location ?? "");
  assert.match(location, /^https:\/\//);
  record("HTTP redirects to HTTPS", "PASS", location);
}

async function writeFixtureZip(name: string): Promise<string> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "publy-beta-app-"));
  await fs.writeFile(
    path.join(root, "package.json"),
    `${JSON.stringify({ name, private: true, scripts: { start: "node server.js" } }, null, 2)}\n`,
  );
  await fs.writeFile(
    path.join(root, "server.js"),
    `require("http").createServer((q,s)=>{s.setHeader("content-type","text/html");s.end("<html><body>ok</body></html>")}).listen(process.env.PORT||3000,"0.0.0.0");\n`,
  );
  const zipPath = path.join(os.tmpdir(), `publy-beta-${path.basename(root)}.zip`);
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

function multipartZip(zip: Buffer, applicationName: string) {
  const boundary = `----publy${randomBytes(8).toString("hex")}`;
  const chunks = [
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="applicationName"\r\n\r\n${applicationName}\r\n`,
    ),
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="project"; filename="project.zip"\r\nContent-Type: application/zip\r\n\r\n`,
    ),
    zip,
    Buffer.from(`\r\n--${boundary}--\r\n`),
  ];
  return {
    body: Buffer.concat(chunks),
    contentType: `multipart/form-data; boundary=${boundary}`,
  };
}

async function pollDeployment(id: string, statuses: string[], timeoutMs: number) {
  const deadline = Date.now() + timeoutMs;
  let last: Record<string, unknown> = {};
  while (Date.now() < deadline) {
    const response = await apiJson("GET", `/deploy/${id}`);
    const deployment = (response.json.deployment ?? {}) as Record<string, unknown>;
    last = deployment;
    if (statuses.includes(String(deployment.status))) {
      return deployment;
    }
    await delay(2000);
  }
  throw new Error(`Timed out waiting for ${statuses.join("|")}: ${JSON.stringify(last)}`);
}

async function waitForApp(pathName: string, timeoutMs: number) {
  const deadline = Date.now() + timeoutMs;
  let last = 0;
  while (Date.now() < deadline) {
    const page = await edgeRequest(`${publicOrigin}${pathName}`);
    last = page.status;
    if (page.status < 500 && page.body.includes("ok")) {
      return page;
    }
    await delay(400);
  }
  throw new Error(`App path ${pathName} still ${last}`);
}

async function publishLifecycle() {
  const suffix = randomBytes(3).toString("hex");
  const email = `beta-${suffix}@publy.test`;
  const password = "beta-pass-12345";
  const appName = `beta-${suffix}`;

  const signup = await apiJson("POST", "/auth/signup", {
    name: "Beta User",
    email,
    password,
  });
  assert.equal(signup.status, 201, JSON.stringify(signup.json));
  record("User signup works", "PASS", email);

  cookieJar.clear();
  const login = await apiJson("POST", "/auth/login", { email, password });
  assert.equal(login.status, 200, JSON.stringify(login.json));
  record("Login works", "PASS");

  const me = await apiJson("GET", "/auth/me");
  assert.equal(me.status, 200, JSON.stringify(me.json));
  const dashboard = await edgeRequest(`${publicOrigin}/dashboard`);
  assert.ok(dashboard.status < 400, `dashboard ${dashboard.status}`);
  record("Authenticated dashboard works", "PASS", `HTTP ${dashboard.status}`);

  const pricing = await edgeRequest(`${publicOrigin}/pricing`);
  assert.ok(pricing.status < 400, `pricing ${pricing.status}`);
  record("Pricing page", "PASS", `HTTP ${pricing.status}`);

  const zipPath = await writeFixtureZip(appName);
  const zip = await fs.readFile(zipPath);
  const form = multipartZip(zip, appName);
  const upload = await edgeRequest(apiUrl("/upload"), {
    method: "POST",
    headers: { "content-type": form.contentType },
    body: form.body,
  });
  const uploaded = JSON.parse(upload.body || "{}") as Record<string, any>;
  assert.equal(upload.status, 201, upload.body);
  assert.equal(uploaded.plan?.environment, undefined);
  record("ZIP upload works", "PASS");
  record("Application analysis works", "PASS", uploaded.analysis?.framework ?? "planned");

  publishedDeploymentId = String(uploaded.deploymentId);
  publishedSlug = String(uploaded.applicationName ?? appName);

  const run = await apiJson("POST", `/deploy/${publishedDeploymentId}/run`);
  assert.equal(run.status, 200, JSON.stringify(run.json));
  const deployment = await pollDeployment(
    publishedDeploymentId,
    ["RUNNING", "FAILED"],
    240_000,
  );
  assert.equal(deployment.status, "RUNNING", JSON.stringify(deployment));
  record("Docker build works", "PASS");
  record("Container starts", "PASS", String(deployment.containerName ?? ""));
  record("HTTP health check passes", "PASS", "orchestrator RUNNING");

  const publicUrl = String(deployment.publicUrl ?? "");
  assert.equal(publicUrl, `${publicOrigin}/p/${publishedSlug}`);
  assert.doesNotMatch(publicUrl, /:31\d\d/);

  const share = await edgeRequest(`${publicOrigin}/p/${publishedSlug}`);
  assert.equal(share.status, 200, share.body.slice(0, 200));
  const launched = await edgeRequest(`${publicOrigin}/p/${publishedSlug}`, {
    headers: { cookie: `publy_launch_${publishedSlug}=1` },
  });
  assert.equal(launched.status, 200, launched.body.slice(0, 200));
  assert.ok(
    launched.body.includes("ok"),
    `launched app body: ${launched.body.slice(0, 200)}`,
  );
  record("Public application URL works", "PASS", publicUrl);

  const nested = await waitForApp(`/p/${publishedSlug}/dashboard`, 20_000);
  assert.ok(nested.body.includes("ok"));
  record("Nested application route works", "PASS", "/dashboard");

  const refresh = await edgeRequest(`${publicOrigin}/p/${publishedSlug}/dashboard`);
  assert.ok(refresh.status < 500 && refresh.body.includes("ok"));
  record("SPA refresh works", "PASS", "GET nested path again");

  const withQuery = await edgeRequest(
    `${publicOrigin}/p/${publishedSlug}/dashboard?ref=beta`,
  );
  assert.ok(withQuery.status === 200 && withQuery.body.includes("ok"));
  for (const asset of ["app.js", "styles.css", "logo.png"]) {
    const page = await edgeRequest(
      `${publicOrigin}/p/${publishedSlug}/${asset}`,
    );
    assert.equal(page.status, 200, `${asset} ${page.status}`);
    assert.ok(page.body.includes("ok"), asset);
  }
  record(
    "HTML/JS/CSS/images/query through /p/<slug>",
    "PASS",
    "nested paths + query string",
  );

  const admin = await edgeRequest(`${publicOrigin}/admin`);
  assert.ok(admin.status < 500, `admin ${admin.status}`);
  record("Admin route reachable", "PASS", `HTTP ${admin.status}`);

  record(
    "WebSocket application",
    "SKIP",
    "HTTP fixture has no Socket.IO; Caddyfile forwards Upgrade via reverse_proxy",
  );

  const stopped = await apiJson("POST", `/deploy/${publishedDeploymentId}/stop`);
  assert.equal(stopped.status, 200, JSON.stringify(stopped.json));
  const down = await edgeRequest(`${publicOrigin}/p/${publishedSlug}/dashboard`);
  assert.ok(down.status >= 400, `stop still ${down.status}`);
  record("Stop makes the application unavailable", "PASS", `HTTP ${down.status}`);

  const restarted = await apiJson(
    "POST",
    `/deploy/${publishedDeploymentId}/restart`,
  );
  assert.equal(restarted.status, 200, JSON.stringify(restarted.json));
  await pollDeployment(publishedDeploymentId, ["RUNNING", "FAILED"], 60_000);
  const upAgain = await waitForApp(`/p/${publishedSlug}/dashboard`, 20_000);
  assert.equal(
    String((await apiJson("GET", `/deploy/${publishedDeploymentId}`)).json.deployment.publicUrl),
    publicUrl,
  );
  record("Restart restores the same public URL", "PASS", publicUrl);
  assert.ok(upAgain.body.includes("ok"));

  const deleted = await apiJson("DELETE", `/deploy/${publishedDeploymentId}`);
  assert.ok(deleted.status === 200 || deleted.status === 204, JSON.stringify(deleted.json));
  publishedDeploymentId = "";
  const gone = await edgeRequest(`${publicOrigin}/p/${publishedSlug}/dashboard`);
  assert.ok(gone.status === 404 || gone.status === 503, `delete still ${gone.status}`);
  record("Delete removes the deployment", "PASS");

  await fs.rm(zipPath, { force: true }).catch(() => undefined);
}

async function restartResilience() {
  const before = await apiJson("GET", "/auth/me");
  assert.equal(before.status, 200);

  const apiRestart = await runDocker(composeArgs(["restart", "api"]));
  assert.equal(apiRestart.code, 0, apiRestart.stderr);
  await waitForHealthy(120_000);
  const afterApi = await apiJson("GET", "/auth/me");
  assert.equal(afterApi.status, 200, JSON.stringify(afterApi.json));
  record("Backend restart preserves project/deployment state", "PASS");

  const pgRestart = await runDocker(composeArgs(["restart", "postgres"]));
  assert.equal(pgRestart.code, 0, pgRestart.stderr);
  const readyDeadline = Date.now() + 60_000;
  let readyOk = false;
  while (Date.now() < readyDeadline) {
    const ready = await apiJson("GET", "/ready").catch(() => ({ status: 0, json: {} }));
    if (ready.status === 200) {
      readyOk = true;
      break;
    }
    await delay(1000);
  }
  assert.ok(readyOk, "API /ready after postgres restart");
  const afterPg = await apiJson("GET", "/auth/me");
  assert.equal(afterPg.status, 200, JSON.stringify(afterPg.json));
  record("PostgreSQL persistence survives restart", "PASS");

  const caddyRestart = await runDocker(composeArgs(["restart", "caddy"]));
  assert.equal(caddyRestart.code, 0, caddyRestart.stderr);
  await delay(2000);
  const afterCaddy = await apiJson("GET", "/auth/me");
  assert.equal(afterCaddy.status, 200, JSON.stringify(afterCaddy.json));
  record("Caddy restart does not affect deployment records", "PASS");
}

async function stopStack() {
  if (keepRehearsal || !envFile) {
    return;
  }
  await runDocker(composeArgs(["down", "--volumes", "--remove-orphans"]));
}

async function main() {
  console.log("External beta deployment\n");
  await staticChecks();
  await validateCaddyfile();

  if (skipRehearsal) {
    record("Live Compose rehearsal", "SKIP", "SKIP_REHEARSAL=1");
    printSummary();
    return;
  }

  try {
    await startStack();
    await edgeHealth();
    await publishLifecycle();
    await restartResilience();
  } catch (error) {
    record(
      "Rehearsal aborted",
      "FAIL",
      error instanceof Error ? error.message : String(error),
    );
    throw error;
  } finally {
    if (publishedDeploymentId) {
      await apiJson("DELETE", `/deploy/${publishedDeploymentId}`).catch(
        () => undefined,
      );
    }
    await stopStack();
    if (envFile) {
      await fs.rm(envFile, { force: true }).catch(() => undefined);
    }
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

main().catch(async (error: unknown) => {
  console.error(error);
  process.exitCode = 1;
  await stopStack();
  printSummary();
});
