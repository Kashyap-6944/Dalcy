/**
 * Cold deployment validation.
 *
 * Proves a known-good app can go from no application image / container /
 * reusable application build cache to a public /p/<slug> URL through the
 * ordinary Publy publish flow.
 *
 * Run:
 *   npm run test:cold-deploy
 *
 * Optional environment:
 *   COLD_DEPLOY_APP_DIR   PulseBoard (or other) project directory
 *   COLD_DEPLOY_ZIP       Alternative: a ZIP uploaded via POST /upload
 *   COLD_DEPLOY_NAME      Application name (default: pulseboard)
 *   COLD_LEVEL            1 | 2 | 3  (default: 3, falls back if unsafe)
 *   PUBLY_API_URL         default http://localhost:4000
 *   PUBLIC_APP_BASE_URL   default http://localhost:3000
 *
 * Architecture (do not redesign — this test only observes it):
 *   Image:     publy-{deploymentId}
 *   Container: publy-{deploymentId}
 *   Build:     docker build -t publy-{id} -f generated/{id}/Dockerfile
 *              uploads/{id}/project   (no --no-cache; BuildKit is default)
 *   Artifacts: uploads/{id}/project, generated/{id}/Dockerfile
 *   Reuse:     a new UUID cannot reuse the previous image *name*, but
 *              BuildKit can replay identical Dockerfile steps (COPY,
 *              npm ci, vite build) unless unused build cache is pruned.
 *   Delete:    Publy removes the container, not the image or BuildKit cache.
 *
 * Why `docker builder prune --all --force` is used at Level 2+:
 *   Removing `publy-<id>` does not drop BuildKit records. The next build
 *   of the same PulseBoard Dockerfile would show CACHED on COPY / npm.
 *   `builder prune --all` removes unused *build cache only* — not images,
 *   containers, volumes, or unrelated developer data.
 *   We never run `docker system prune -a`.
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const cliEntry = path.join(repoRoot, "publy-cli", "index.ts");
const spaBrowser = path.join(repoRoot, "scripts", "verify-spa-browser.mjs");
const apiUrl = process.env.PUBLY_API_URL ?? "http://localhost:4000";
const appBaseUrl = (process.env.PUBLIC_APP_BASE_URL ?? "http://localhost:3000").replace(
  /\/$/,
  "",
);
const appName = (process.env.COLD_DEPLOY_NAME ?? "pulseboard").toLowerCase();
const requestedLevel = parseLevel(process.env.COLD_LEVEL ?? "3");
const defaultAppDir = path.resolve(repoRoot, "..", "Dalcy_testing", "pulseboard");

type ColdLevel = 1 | 2 | 3;

type Report = {
  testApplication: string;
  coldnessLevel: ColdLevel | "none";
  previousImageRemoved: boolean;
  previousContainerRemoved: boolean;
  buildCacheReused: boolean;
  baseImagePulledFresh: boolean;
  dependenciesInstalledFresh: boolean;
  imageBuilt: boolean;
  containerStarted: boolean;
  healthPassed: boolean;
  publicAccessible: boolean;
  nestedRouteWorks: boolean;
  refreshWorks: boolean;
  deploymentDeleted: boolean;
  cleanupVerified: boolean;
};

function parseLevel(raw: string): ColdLevel {
  if (raw === "1" || raw === "2" || raw === "3") return Number(raw) as ColdLevel;
  throw new Error(`COLD_LEVEL must be 1, 2, or 3 (got ${raw})`);
}

function delay(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function execDocker(args: string[]): Promise<{ code: number; out: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn("docker", args, { windowsHide: true });
    let out = "";
    child.stdout.on("data", (chunk) => {
      out += String(chunk);
    });
    child.stderr.on("data", (chunk) => {
      out += String(chunk);
    });
    child.on("error", reject);
    child.on("close", (code) => resolve({ code: code ?? 1, out }));
  });
}

async function dockerLines(args: string[]): Promise<string[]> {
  const result = await execDocker(args);
  if (result.code !== 0) return [];
  return result.out
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

async function dockerOk(args: string[]): Promise<boolean> {
  const result = await execDocker(args);
  return result.code === 0;
}

async function httpJson(method: string, url: string, init?: RequestInit) {
  let lastError: unknown;
  for (let attempt = 1; attempt <= 4; attempt += 1) {
    try {
      const response = await fetch(url, { method, redirect: "manual", ...init });
      const text = await response.text();
      let body: Record<string, unknown> = {};
      try {
        body = text ? (JSON.parse(text) as Record<string, unknown>) : {};
      } catch {
        body = { raw: text };
      }
      return { status: response.status, body, text };
    } catch (error) {
      lastError = error;
      await delay(400 * attempt);
    }
  }
  throw lastError instanceof Error ? lastError : new Error("fetch failed");
}

async function resolveAppSource(): Promise<
  { kind: "dir"; path: string } | { kind: "zip"; path: string }
> {
  if (process.env.COLD_DEPLOY_ZIP) {
    const zipPath = path.resolve(process.env.COLD_DEPLOY_ZIP);
    await fs.access(zipPath);
    return { kind: "zip", path: zipPath };
  }

  const dir = path.resolve(process.env.COLD_DEPLOY_APP_DIR ?? defaultAppDir);
  await fs.access(path.join(dir, "package.json"));
  return { kind: "dir", path: dir };
}

async function backendReachable() {
  for (let i = 0; i < 20; i += 1) {
    try {
      const response = await fetch(`${apiUrl}/health`, {
        signal: AbortSignal.timeout(5_000),
      });
      if (response.ok) return true;
    } catch {
      // retry
    }
    await delay(500);
  }
  return false;
}

async function frontendReachable() {
  for (let i = 0; i < 30; i += 1) {
    try {
      const response = await fetch(appBaseUrl, {
        signal: AbortSignal.timeout(8_000),
      });
      if (response.status > 0) return true;
    } catch {
      // retry — Next may still be compiling the first page
    }
    await delay(1_000);
  }
  return false;
}

type KnownArtifact = {
  deploymentIds: string[];
  containers: string[];
  images: string[];
};

async function discoverPulseboardArtifacts(): Promise<KnownArtifact> {
  const deploymentIds = new Set<string>();
  const containers = new Set<string>();
  const images = new Set<string>();

  const listed = await httpJson("GET", `${apiUrl}/deployments`);
  const deployments = (listed.body.deployments as Array<{
    deploymentId?: string;
    applicationName?: string | null;
    containerName?: string | null;
    imageName?: string | null;
  }>) ?? [];

  for (const deployment of deployments) {
    if ((deployment.applicationName ?? "").toLowerCase() !== appName) continue;
    if (deployment.deploymentId) deploymentIds.add(deployment.deploymentId);
    if (deployment.containerName) containers.add(deployment.containerName);
    if (deployment.imageName) images.add(deployment.imageName);
    if (deployment.deploymentId) {
      containers.add(`publy-${deployment.deploymentId}`);
      images.add(`publy-${deployment.deploymentId}`);
    }
  }

  const labeled = await dockerLines([
    "ps",
    "-a",
    "--filter",
    `label=publy.application-name=${appName}`,
    "--format",
    "{{.Names}}|{{.Image}}",
  ]);
  for (const row of labeled) {
    const [name, image] = row.split("|");
    if (name) containers.add(name);
    if (image) images.add(image);
    const id = name?.match(/^publy-(.+)$/)?.[1];
    if (id) {
      deploymentIds.add(id);
      images.add(`publy-${id}`);
    }
  }

  const uploadsRoot = path.join(repoRoot, "backend", "uploads");
  try {
    const folders = await fs.readdir(uploadsRoot, { withFileTypes: true });
    for (const folder of folders) {
      if (!folder.isDirectory()) continue;
      const pkgPath = path.join(uploadsRoot, folder.name, "project", "package.json");
      try {
        const pkg = JSON.parse(await fs.readFile(pkgPath, "utf8")) as {
          name?: string;
        };
        if ((pkg.name ?? "").toLowerCase() !== appName) continue;
        deploymentIds.add(folder.name);
        containers.add(`publy-${folder.name}`);
        images.add(`publy-${folder.name}`);
      } catch {
        // missing or unreadable package.json
      }
    }
  } catch {
    // uploads directory may be empty or absent
  }

  return {
    deploymentIds: [...deploymentIds],
    containers: [...containers],
    images: [...images],
  };
}

async function deleteViaPubly(deploymentId: string): Promise<boolean> {
  const result = await httpJson("DELETE", `${apiUrl}/deploy/${deploymentId}`);
  return result.status === 200 || result.status === 404;
}

async function removeContainer(name: string): Promise<void> {
  await execDocker(["rm", "-f", name]);
}

async function removeImage(name: string): Promise<boolean> {
  const result = await execDocker(["rmi", "-f", name]);
  return result.code === 0 || result.out.includes("No such image");
}

async function imageExists(name: string): Promise<boolean> {
  return dockerOk(["image", "inspect", name]);
}

async function containerExists(name: string): Promise<boolean> {
  // Image and container share the publy-{id} name. Inspect must be typed
  // or a leftover image makes a removed container look still present.
  return dockerOk(["inspect", "--type=container", name]);
}

async function pruneBuilderCache(): Promise<string> {
  const result = await execDocker(["builder", "prune", "--all", "--force"]);
  return result.out.trim();
}

async function tryRemoveBaseImage(baseImage: string): Promise<{
  removed: boolean;
  reason: string;
}> {
  const dependents = await dockerLines([
    "ps",
    "-a",
    "--filter",
    `ancestor=${baseImage}`,
    "--format",
    "{{.Names}}",
  ]);
  const foreign = dependents.filter((name) => {
    const match = name.match(/^publy-(.+)$/);
    return !match;
  });
  if (foreign.length > 0) {
    return {
      removed: false,
      reason: `base image ${baseImage} is used by non-Publy containers: ${foreign.join(", ")}`,
    };
  }

  const result = await execDocker(["rmi", baseImage]);
  if (result.code === 0 || result.out.toLowerCase().includes("no such image")) {
    return { removed: true, reason: `removed local tag ${baseImage}` };
  }
  return {
    removed: false,
    reason: `could not remove ${baseImage}: ${result.out.trim() || `exit ${result.code}`}`,
  };
}

function classifyBuildLogs(logs: string[]) {
  const joined = logs.join("\n");
  const cachedLines = logs.filter((line) =>
    /\bCACHED\b|---> Using cache/i.test(line),
  );
  const appStepCached = logs.some((line) =>
    /\bCACHED\b/i.test(line) &&
    /(COPY \. \.|npm ci|npm install|pnpm install|yarn install|vite build|tsc)/i.test(
      line,
    ),
  );
  const installFresh = logs.some((line) =>
    /RUN (npm ci|npm install|pnpm install|yarn install)/i.test(line) &&
    !/\bCACHED\b/i.test(line),
  ) && !appStepCached;
  const pulled = /Pulling from library\/|Unable to find image|download complete/i.test(
    joined,
  );
  const fromCachedOnly =
    /CACHED.*FROM |#\d+ \[internal\] load metadata/i.test(joined) && !pulled;

  return {
    cachedLines,
    appStepCached,
    installFresh,
    pulled,
    fromCachedOnly,
    joined,
  };
}

async function fetchLogs(deploymentId: string): Promise<string[]> {
  const result = await httpJson("GET", `${apiUrl}/deploy/${deploymentId}/logs`);
  const entries = Array.isArray(result.body)
    ? result.body
    : ((result.body.logs as unknown[]) ?? []);
  return (entries as Array<{ message?: string }>).map((entry) => entry.message ?? "");
}

function runPublishFromDirectory(cwd: string, name: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      [
        path.join(repoRoot, "backend", "node_modules", "tsx", "dist", "cli.mjs"),
        cliEntry,
        "publish",
        "--name",
        name,
      ],
      {
        cwd,
        env: {
          ...process.env,
          PUBLY_API_URL: apiUrl,
          PUBLIC_APP_BASE_URL: appBaseUrl,
        },
      },
    );
    let output = "";
    child.stdout.on("data", (chunk) => {
      output += String(chunk);
    });
    child.stderr.on("data", (chunk) => {
      output += String(chunk);
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) resolve(output);
      else reject(new Error(`publy publish exited ${code}\n${output}`));
    });
  });
}

async function uploadZipAndDeploy(zipPath: string, name: string) {
  const bytes = await fs.readFile(zipPath);
  const form = new FormData();
  form.append("applicationName", name);
  form.append(
    "project",
    new Blob([new Uint8Array(bytes)], { type: "application/zip" }),
    "project.zip",
  );
  const upload = await fetch(`${apiUrl}/upload`, { method: "POST", body: form });
  const uploaded = (await upload.json()) as {
    success?: boolean;
    deploymentId?: string;
    applicationName?: string;
    error?: string;
  };
  if (!upload.ok || !uploaded.deploymentId) {
    throw new Error(`upload failed ${upload.status}: ${JSON.stringify(uploaded)}`);
  }
  const run = await fetch(`${apiUrl}/deploy/${uploaded.deploymentId}/run`, {
    method: "POST",
  });
  const body = await run.text();
  if (!run.ok) {
    throw new Error(`deploy run failed ${run.status}: ${body}`);
  }
  return {
    deploymentId: uploaded.deploymentId,
    applicationName: uploaded.applicationName ?? name,
    output: body,
  };
}

function extractDeploymentId(text: string) {
  const match = text.match(
    /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i,
  );
  if (!match) throw new Error(`No deployment id in:\n${text}`);
  return match[0];
}

async function waitForRunning(id: string) {
  const deadline = Date.now() + 12 * 60_000;
  while (Date.now() < deadline) {
    const result = await httpJson("GET", `${apiUrl}/deploy/${id}`);
    const deployment = result.body.deployment as { status?: string } | undefined;
    if (deployment?.status === "RUNNING") return result.body;
    if (deployment?.status === "FAILED") {
      throw new Error(`Deployment FAILED: ${JSON.stringify(result.body)}`);
    }
    await delay(2_000);
  }
  throw new Error("Deployment did not reach RUNNING");
}

async function verifyHttp(slug: string) {
  const cookie = `publy_launch_${slug}=1`;
  const home = await fetch(`${appBaseUrl}/p/${slug}/`, {
    headers: { cookie },
    redirect: "follow",
  });
  const html = await home.text();
  assert.equal(home.status, 200, `GET /p/${slug}/ must be 200`);
  assert.match(html, /<div id="root"|PulseBoard|Run product ops/i);

  const assets = [
    ...html.matchAll(/(?:href|src)="([^"]+\.(?:css|js))"/g),
  ].map((match) => match[1]);
  const publicAssets = assets.filter((href) => href.includes(`/p/${slug}/`));
  assert.ok(publicAssets.length > 0, "rewritten CSS/JS assets must be present");
  for (const href of publicAssets.slice(0, 4)) {
    const url = href.startsWith("http") ? href : `${appBaseUrl}${href}`;
    const asset = await fetch(url, { headers: { cookie } });
    assert.equal(asset.status, 200, `asset ${href} must load`);
  }

  const nested = await fetch(`${appBaseUrl}/p/${slug}/dashboard`, {
    headers: { cookie },
    redirect: "follow",
  });
  assert.equal(nested.status, 200, `GET /p/${slug}/dashboard must be 200`);
  return { html, assetCount: publicAssets.length };
}

function runSpaBrowser(slug: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [spaBrowser, slug], {
      env: {
        ...process.env,
        PUBLIC_APP_BASE_URL: appBaseUrl,
      },
    });
    let output = "";
    child.stdout.on("data", (chunk) => {
      output += String(chunk);
    });
    child.stderr.on("data", (chunk) => {
      output += String(chunk);
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) resolve(output);
      else reject(new Error(`SPA browser verification exited ${code}\n${output}`));
    });
  });
}

function printReport(report: Report) {
  const yn = (value: boolean) => (value ? "YES" : "NO");
  console.log("");
  console.log("COLD DEPLOYMENT RESULT");
  console.log("");
  console.log(`- Test application: ${report.testApplication}`);
  console.log(`- Coldness level achieved: Level ${report.coldnessLevel}`);
  console.log(`- Previous deployment image removed: ${yn(report.previousImageRemoved)}`);
  console.log(`- Previous container removed: ${yn(report.previousContainerRemoved)}`);
  console.log(`- Docker build cache reused: ${yn(report.buildCacheReused)}`);
  console.log(`- Base image pulled fresh: ${yn(report.baseImagePulledFresh)}`);
  console.log(`- Dependencies installed fresh: ${yn(report.dependenciesInstalledFresh)}`);
  console.log(`- Docker image built successfully: ${yn(report.imageBuilt)}`);
  console.log(`- Container started: ${yn(report.containerStarted)}`);
  console.log(`- Health check passed: ${yn(report.healthPassed)}`);
  console.log(`- /p/<slug> accessible: ${yn(report.publicAccessible)}`);
  console.log(`- Nested route works: ${yn(report.nestedRouteWorks)}`);
  console.log(`- Refresh works: ${yn(report.refreshWorks)}`);
  console.log(`- Deployment deleted successfully: ${yn(report.deploymentDeleted)}`);
  console.log(`- Cleanup verified: ${yn(report.cleanupVerified)}`);
}

async function main() {
  const report: Report = {
    testApplication: appName,
    coldnessLevel: "none",
    previousImageRemoved: true,
    previousContainerRemoved: true,
    buildCacheReused: false,
    baseImagePulledFresh: false,
    dependenciesInstalledFresh: false,
    imageBuilt: false,
    containerStarted: false,
    healthPassed: false,
    publicAccessible: false,
    nestedRouteWorks: false,
    refreshWorks: false,
    deploymentDeleted: false,
    cleanupVerified: false,
  };

  if (!(await backendReachable()) || !(await frontendReachable())) {
    throw Object.assign(
      new Error("Publy backend/frontend are not running. Start them, then rerun."),
      { kind: "A" },
    );
  }

  const source = await resolveAppSource();
  console.log(`Cold deploy source: ${source.kind} ${source.path}`);
  console.log(`Requested coldness: Level ${requestedLevel}`);

  const baseImage = "node:22-alpine";

  // --- PHASE 1: targeted cleanup ------------------------------------------
  console.log("");
  console.log("PHASE 1 — BASELINE CLEANUP");
  const before = await discoverPulseboardArtifacts();
  console.log(
    `Known ${appName} artifacts: ${before.deploymentIds.length} deployments, ${before.containers.length} containers, ${before.images.length} images`,
  );

  for (const id of before.deploymentIds) {
    const ok = await deleteViaPubly(id);
    console.log(`  Publy delete ${id}: ${ok ? "ok" : "failed"}`);
  }
  for (const name of before.containers) {
    if (await containerExists(name)) {
      await removeContainer(name);
      console.log(`  removed leftover container ${name}`);
    }
  }
  for (const name of before.images) {
    if (await imageExists(name)) {
      const removed = await removeImage(name);
      console.log(`  removed leftover image ${name}: ${removed}`);
    }
  }

  const leftoverContainers = (
    await Promise.all(
      before.containers.map(async (name) =>
        (await containerExists(name)) ? name : null,
      ),
    )
  ).filter(Boolean);
  const leftoverImages = (
    await Promise.all(
      before.images.map(async (name) => ((await imageExists(name)) ? name : null)),
    )
  ).filter(Boolean);
  report.previousContainerRemoved = leftoverContainers.length === 0;
  report.previousImageRemoved = leftoverImages.length === 0;
  if (!report.previousContainerRemoved || !report.previousImageRemoved) {
    throw Object.assign(
      new Error(
        `Could not remove previous artifacts. containers=${leftoverContainers} images=${leftoverImages}`,
      ),
      { kind: "B" },
    );
  }

  let achieved: ColdLevel = 1;
  if (requestedLevel >= 2) {
    console.log(
      "Clearing unused BuildKit cache (docker builder prune --all --force).",
    );
    console.log(
      "This does not delete images, containers, volumes, or unrelated apps.",
    );
    const pruned = await pruneBuilderCache();
    console.log(pruned ? `  prune: ${pruned.split(/\r?\n/).slice(-3).join(" | ")}` : "  prune: done");
    achieved = 2;
  }

  let baseRemovalNote = "base image left in place (Level 2)";
  if (requestedLevel >= 3) {
    const attempt = await tryRemoveBaseImage(baseImage);
    baseRemovalNote = attempt.reason;
    if (attempt.removed) {
      achieved = 3;
    } else {
      console.log(`Level 3 not safe/possible: ${attempt.reason}`);
      console.log("Continuing at Level 2 (fresh application build + cleared BuildKit cache).");
    }
  }
  report.coldnessLevel = achieved;
  console.log(`Coldness after cleanup: Level ${achieved}`);
  console.log(`Base image: ${baseRemovalNote}`);

  // --- PHASE 2: ordinary publish ------------------------------------------
  console.log("");
  console.log("PHASE 2 — COLD PUBLISH (ordinary Publy flow, no --no-cache)");
  let deploymentId: string;
  let slug = appName;
  try {
    if (source.kind === "dir") {
      const output = await runPublishFromDirectory(source.path, appName);
      deploymentId = extractDeploymentId(output);
      slug =
        output.match(/Application\s+(\S+)/)?.[1] ??
        output.match(/\/p\/([a-z0-9-]+)/i)?.[1] ??
        appName;
      console.log(output);
    } else {
      const uploaded = await uploadZipAndDeploy(source.path, appName);
      deploymentId = uploaded.deploymentId;
      slug = uploaded.applicationName;
    }
  } catch (error) {
    throw Object.assign(error instanceof Error ? error : new Error(String(error)), {
      kind: "C",
    });
  }

  const deploymentBody = await waitForRunning(deploymentId);
  const deployment = deploymentBody.deployment as {
    status?: string;
    url?: string;
    imageName?: string;
    containerName?: string;
    framework?: string;
    runtime?: string;
    applicationName?: string | null;
  };
  slug = deployment.applicationName ?? slug;
  const runtime = deploymentBody.runtime as {
    baseImage?: string;
    installCommand?: string;
    packageManager?: string;
  } | null;

  // --- PHASE 3: cold build evidence ---------------------------------------
  console.log("");
  console.log("PHASE 3 — VERIFY COLD BUILD");
  const logs = await fetchLogs(deploymentId);
  const classified = classifyBuildLogs(logs);
  report.buildCacheReused = classified.appStepCached;
  report.baseImagePulledFresh = classified.pulled && achieved === 3;
  report.dependenciesInstalledFresh = classified.installFresh || !classified.appStepCached;
  report.imageBuilt = logs.some((line) => /Image publy-.+ built successfully/i.test(line));
  report.containerStarted = logs.some((line) => /Container publy-.+ started/i.test(line));
  report.healthPassed = logs.some((line) => /Health check passed/i.test(line));

  console.log(`  framework: ${deployment.framework ?? "(unknown)"}`);
  console.log(`  runtime: ${deployment.runtime ?? "(unknown)"}`);
  console.log(`  base image: ${runtime?.baseImage ?? baseImage}`);
  console.log(`  package manager: ${runtime?.packageManager ?? "(unknown)"}`);
  console.log(`  install: ${runtime?.installCommand ?? "(unknown)"}`);
  console.log(`  image: ${deployment.imageName ?? `publy-${deploymentId}`}`);
  console.log(`  container: ${deployment.containerName ?? `publy-${deploymentId}`}`);
  console.log(`  status: ${deployment.status}`);
  console.log(`  url: ${deployment.url ?? `${appBaseUrl}/p/${slug}/`}`);
  console.log(`  application-step cache hits: ${classified.appStepCached ? "YES" : "NO"}`);
  if (classified.cachedLines.length > 0) {
    console.log("  cached Docker lines:");
    for (const line of classified.cachedLines.slice(0, 12)) {
      console.log(`    ${line}`);
    }
  } else {
    console.log("  no CACHED lines recorded in deployment logs");
  }

  assert.equal(deployment.status, "RUNNING");
  assert.ok(report.imageBuilt, "Docker image build log missing");
  assert.ok(report.containerStarted, "container start log missing");
  assert.ok(report.healthPassed, "health check log missing");
  if (achieved >= 2 && classified.appStepCached) {
    throw Object.assign(
      new Error(
        "Application Dockerfile steps were reused from BuildKit cache. Coldness failed.",
      ),
      { kind: "B" },
    );
  }

  // --- PHASE 4: application verification ----------------------------------
  console.log("");
  console.log("PHASE 4 — APPLICATION VERIFICATION");
  const http = await verifyHttp(slug);
  report.publicAccessible = true;
  console.log(`  GET /p/${slug}/ 200, ${http.assetCount} rewritten assets loaded`);
  report.nestedRouteWorks = true;
  console.log(`  GET /p/${slug}/dashboard 200`);

  let browser = "";
  let browserError: Error | undefined;
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    try {
      browser = await runSpaBrowser(slug);
      browserError = undefined;
      break;
    } catch (error) {
      browserError = error instanceof Error ? error : new Error(String(error));
      console.log(`  SPA browser attempt ${attempt} failed; ${attempt < 2 ? "retrying" : "giving up"}`);
      console.log(browserError.message);
    }
  }
  if (browser) console.log(browser.trim());
  report.refreshWorks = /ok {2}E refresh \/dashboard/.test(browser);
  if (!report.refreshWorks) {
    throw Object.assign(
      browserError ?? new Error("nested route refresh must pass"),
      { kind: "D" },
    );
  }

  // --- PHASE 5: lifecycle cleanup -----------------------------------------
  console.log("");
  console.log("PHASE 5 — CLEANUP");
  const deleted = await deleteViaPubly(deploymentId);
  report.deploymentDeleted = deleted;
  await delay(1_000);
  const stillThere = await containerExists(`publy-${deploymentId}`);
  const afterDelete = await httpJson("GET", `${apiUrl}/deploy/${deploymentId}`);
  let publicAfterStatus = 0;
  for (let attempt = 1; attempt <= 4; attempt += 1) {
    try {
      const publicAfter = await fetch(`${appBaseUrl}/p/${slug}/`, {
        headers: { cookie: `publy_launch_${slug}=1` },
        redirect: "follow",
        signal: AbortSignal.timeout(8_000),
      });
      publicAfterStatus = publicAfter.status;
      break;
    } catch {
      await delay(400 * attempt);
    }
  }
  report.cleanupVerified =
    !stillThere &&
    (afterDelete.status === 404 ||
      (afterDelete.body.deployment as { status?: string } | undefined)?.status ===
        "DELETED") &&
    publicAfterStatus !== 0 &&
    publicAfterStatus !== 200;

  console.log(`  Publy delete: ${deleted ? "ok" : "failed"}`);
  console.log(`  container publy-${deploymentId} present: ${stillThere}`);
  console.log(`  registry lookup: HTTP ${afterDelete.status}`);
  console.log(`  public /p/${slug}/ after delete: HTTP ${publicAfterStatus}`);

  const leftoverImage = await imageExists(`publy-${deploymentId}`);
  console.log("");
  console.log("Intentionally remaining after Publy delete:");
  console.log(
    `  - application image publy-${deploymentId}: ${leftoverImage ? "present (Publy delete does not rmi)" : "absent"}`,
  );
  console.log(
    `  - ${baseImage}: ${(await imageExists(baseImage)) ? "present locally" : "absent"}`,
  );
  console.log(
    "  - BuildKit cache from this cold build: present again (expected; next cold test re-prunes it)",
  );
  console.log(
    "  - other Publy deployments, volumes, and unrelated images: untouched",
  );

  printReport(report);

  assert.ok(report.deploymentDeleted, "deployment delete failed");
  assert.ok(report.cleanupVerified, "cleanup verification failed");
  console.log("");
  console.log("cold deployment validation: PASS");
}

main().catch((error) => {
  const kind =
    error && typeof error === "object" && "kind" in error
      ? String((error as { kind: string }).kind)
      : "C";
  const label =
    kind === "A"
      ? "A) environment/test setup issue"
      : kind === "B"
        ? "B) Docker caching artifact"
        : kind === "D"
          ? "D) application-specific problem"
          : "C) Publy platform bug (or unclassified publish failure)";
  console.error("");
  console.error(`COLD DEPLOYMENT FAILED — ${label}`);
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
