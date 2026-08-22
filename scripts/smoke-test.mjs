#!/usr/bin/env node
/**
 * Publy dogfood smoke test.
 *
 * Publishes the Publy frontend through Publy and verifies the share + proxy edge:
 *   publish → RUNNING → Share Page → launch → CSS encoding lock → nested routes → cleanup
 *
 * Usage:
 *   node scripts/smoke-test.mjs          # deploys, verifies, then deletes
 *   node scripts/smoke-test.mjs --keep   # leaves the deployment running
 *
 * Encoding unit lock (no Docker): node scripts/test-proxy-encoding.mjs
 *
 * Requires Docker. Starts backend (and frontend when needed) automatically.
 */
import { spawn } from 'node:child_process';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const backendDir = path.join(repoRoot, 'backend');
const frontendDir = path.join(repoRoot, 'frontend');
const cliEntry = path.join(repoRoot, 'publy-cli', 'dist', 'index.js');

const apiUrl = process.env.PUBLY_API_URL ?? 'http://localhost:4000';
const appBaseUrl = (
  process.env.PUBLIC_APP_BASE_URL ?? 'http://localhost:3000'
).replace(/\/$/, '');
const keepDeployment = process.argv.includes('--keep');

const timings = [];
let spawnedBackend = null;
let spawnedFrontend = null;
let deploymentId = null;
let applicationSlug = null;

async function main() {
  console.log('Publy dogfood smoke test');
  console.log(`API:     ${apiUrl}`);
  console.log(`App URL: ${appBaseUrl}`);
  console.log('');

  await step('backend reachable', ensureBackend);
  await step('frontend reachable', ensureFrontend);

  const publishOutput = await step('publy publish (frontend)', publishFrontend);
  deploymentId = extractDeploymentId(publishOutput);
  applicationSlug = extractApplicationSlug(publishOutput) ?? 'publy-dashboard';
  console.log(`  deploymentId: ${deploymentId}`);
  console.log(`  slug:         ${applicationSlug}`);

  const deployment = await step('deployment RUNNING', () =>
    waitForRunning(deploymentId),
  );
  applicationSlug = deployment.applicationName ?? applicationSlug;

  const publicUrl = `${appBaseUrl}/p/${applicationSlug}`;
  const proxyUrl = `${apiUrl}/proxy/${applicationSlug}`;
  console.log(`  publicUrl:    ${publicUrl}`);

  await step('proxy edge (GET /proxy/<slug>)', () => expectHttp200(proxyUrl));
  await step('share page (GET /p/<slug>)', () =>
    expectSharePage(publicUrl),
  );
  await step('launched app (GET /p/<slug> + cookie)', () =>
    expectLaunchedApp(publicUrl, applicationSlug),
  );
  await step('proxied CSS (no content-encoding)', () =>
    expectProxiedCssClean(publicUrl, applicationSlug),
  );
  await step('nested route via proxy', () =>
    expectHttp200(`${proxyUrl}/dashboard`),
  );
  await step('nested route via /p/<slug>', () =>
    expectHttp200(`${publicUrl}/dashboard`),
  );
  await step('SPA nested HTML (refresh /dashboard)', () =>
    expectSpaNestedHtml(`${publicUrl}/dashboard`, applicationSlug),
  );

  console.log('');
  console.log('Timings:');
  for (const { label, durationMs } of timings) {
    console.log(`  ${label.padEnd(36)} ${(durationMs / 1000).toFixed(1)}s`);
  }
  console.log('');
  console.log('SMOKE TEST PASSED');
}

async function step(label, run) {
  const startedAt = Date.now();
  process.stdout.write(`> ${label} ... `);

  try {
    const result = await run();
    const durationMs = Date.now() - startedAt;
    timings.push({ label, durationMs });
    console.log(`ok (${(durationMs / 1000).toFixed(1)}s)`);
    return result;
  } catch (error) {
    console.log('FAILED');
    throw error;
  }
}

async function ensureBackend() {
  if (await isHealthy(`${apiUrl}/health`)) {
    return;
  }

  console.log('\n  backend not running; starting it ...');
  spawnedBackend = spawn(
    process.execPath,
    [path.join(backendDir, 'node_modules', 'tsx', 'dist', 'cli.mjs'), 'src/server.ts'],
    { cwd: backendDir, stdio: 'ignore' },
  );

  await waitUntil(() => isHealthy(`${apiUrl}/health`), 30_000, 'backend');
}

async function ensureFrontend() {
  if (await isFrontendUp()) {
    return;
  }

  console.log('\n  frontend not running; starting it ...');
  spawnedFrontend = spawn(
    process.platform === 'win32' ? 'npm.cmd' : 'npm',
    ['run', 'dev'],
    {
      cwd: frontendDir,
      stdio: 'ignore',
      env: {
        ...process.env,
        PUBLY_API_ORIGIN: apiUrl,
        PUBLIC_APP_BASE_URL: appBaseUrl,
      },
    },
  );

  await waitUntil(isFrontendUp, 60_000, 'frontend');
}

async function isFrontendUp() {
  try {
    const response = await fetch(appBaseUrl, {
      signal: AbortSignal.timeout(2_000),
    });
    // Next may 404 some paths while booting; any HTTP response means it's up.
    return response.status > 0;
  } catch {
    return false;
  }
}

async function isHealthy(url) {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(2_000) });
    return response.ok;
  } catch {
    return false;
  }
}

async function waitUntil(check, timeoutMs, label) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await check()) {
      return;
    }
    await delay(500);
  }
  throw new Error(`${label} did not become ready within ${timeoutMs / 1000}s.`);
}

function publishFrontend() {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [cliEntry, 'publish'], {
      cwd: frontendDir,
      env: {
        ...process.env,
        PUBLY_API_URL: apiUrl,
        PUBLIC_APP_BASE_URL: appBaseUrl,
      },
    });

    let output = '';
    child.stdout.on('data', (chunk) => {
      output += String(chunk);
    });
    child.stderr.on('data', (chunk) => {
      output += String(chunk);
    });

    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) {
        resolve(output);
      } else {
        reject(new Error(`publy publish exited with code ${code}.\n${output}`));
      }
    });
  });
}

function extractDeploymentId(publishOutput) {
  const match = publishOutput.match(
    /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i,
  );

  if (!match) {
    throw new Error(
      `Could not find a deployment id in publish output.\n${publishOutput}`,
    );
  }

  return match[0];
}

function extractApplicationSlug(publishOutput) {
  const match = publishOutput.match(/\/p\/([a-z0-9-]+)/i);
  return match?.[1] ?? null;
}

async function waitForRunning(id) {
  const deadline = Date.now() + 60_000;

  while (Date.now() < deadline) {
    const body = await httpJson('GET', `${apiUrl}/deploy/${id}`);
    const deployment = body.deployment;

    if (deployment.status === 'RUNNING') {
      return deployment;
    }

    if (deployment.status === 'FAILED') {
      throw new Error('Deployment reached FAILED state.');
    }

    await delay(1_000);
  }

  throw new Error('Deployment did not reach RUNNING within 60s of publish.');
}

async function expectHttp200(url, init = {}) {
  const deadline = Date.now() + 30_000;
  let lastFailure = 'no attempt made';

  while (Date.now() < deadline) {
    try {
      const response = await fetch(url, {
        signal: AbortSignal.timeout(10_000),
        redirect: 'manual',
        ...init,
      });

      if (response.status === 200) {
        return;
      }

      lastFailure = `status ${response.status}`;
    } catch (error) {
      lastFailure = error instanceof Error ? error.message : String(error);
    }

    await delay(1_000);
  }

  throw new Error(
    `Expected 200 from ${url} within 30s; last failure: ${lastFailure}.`,
  );
}

/** Exact /p/<slug> with launch cookie must proxy the running app (not Next 404). */
async function expectLaunchedApp(url, slug) {
  const deadline = Date.now() + 30_000;
  let lastFailure = 'no attempt made';

  while (Date.now() < deadline) {
    try {
      const response = await fetch(url, {
        signal: AbortSignal.timeout(10_000),
        redirect: 'manual',
        headers: { cookie: `publy_launch_${slug}=1` },
      });
      const body = await response.text();

      if (
        response.status === 200 &&
        !/This page could not be found|\_\_next_error/i.test(body) &&
        /Location\.prototype/.test(body) &&
        /masked/.test(body)
      ) {
        return;
      }

      lastFailure = `status ${response.status}`;
    } catch (error) {
      lastFailure = error instanceof Error ? error.message : String(error);
    }

    await delay(1_000);
  }

  throw new Error(
    `Expected launched app from ${url} within 30s; last failure: ${lastFailure}.`,
  );
}

/**
 * Direct nested URLs (refresh, shared links) must return HTML with the SPA
 * pathname virtualization boot script — not a JSON 404 from the proxy.
 */
async function expectSpaNestedHtml(url, slug) {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(15_000),
    redirect: 'manual',
    headers: { cookie: `publy_launch_${slug}=1` },
  });
  const body = await response.text();
  const type = response.headers.get('content-type') ?? '';

  if (response.status !== 200) {
    throw new Error(`Nested ${url} → ${response.status}`);
  }
  if (!/text\/html/i.test(type) && !/<html/i.test(body)) {
    throw new Error(`Nested ${url} is not HTML (type=${type})`);
  }
  if (!/Location\.prototype/.test(body) || !/masked/.test(body)) {
    throw new Error(
      `Nested ${url} missing SPA pathname virtualization boot script.`,
    );
  }
  if (/PROJECT_NOT_FOUND|NOT_RUNNING|BAD_GATEWAY/.test(body)) {
    throw new Error(`Nested ${url} returned a proxy error payload.`);
  }
}

/**
 * Lock: fetch()-proxied stylesheets must never advertise Content-Encoding.
 * (Decoded body + gzip header → browser Z_DATA_ERROR → unstyled apps.)
 */
async function expectProxiedCssClean(publicUrl, slug) {
  const cookie = `publy_launch_${slug}=1`;
  const htmlResponse = await fetch(publicUrl, {
    signal: AbortSignal.timeout(15_000),
    headers: { cookie },
  });
  if (htmlResponse.status !== 200) {
    throw new Error(`Launched HTML status ${htmlResponse.status}`);
  }

  const html = await htmlResponse.text();
  const hrefs = [
    ...html.matchAll(
      /(?:href|src)=["']([^"']+\.css(?:\?[^"']*)?)["']/gi,
    ),
  ].map((match) => match[1]);

  if (hrefs.length === 0) {
    // Next apps may inline CSS; still probe common Vite asset path if present in HTML.
    const assetHint = html.match(/\/assets\/[^"'\\\s]+\.css/);
    if (!assetHint) {
      console.log('(no external CSS links — encoding unit test still covers this)');
      return;
    }
    hrefs.push(assetHint[0]);
  }

  const base = new URL(publicUrl.endsWith('/') ? publicUrl : `${publicUrl}/`);

  for (const href of [...new Set(hrefs)].slice(0, 8)) {
    const cssUrl = new URL(href, base).toString();
    const response = await fetch(cssUrl, {
      signal: AbortSignal.timeout(15_000),
      headers: { cookie },
    });
    const encoding = response.headers.get('content-encoding');
    const type = response.headers.get('content-type') ?? '';
    const body = await response.text();

    if (response.status !== 200) {
      throw new Error(`CSS ${cssUrl} → ${response.status}`);
    }
    if (encoding && /gzip|br|deflate/i.test(encoding)) {
      throw new Error(
        `CSS ${cssUrl} forwarded Content-Encoding: ${encoding} after fetch() decode — browsers will drop styles.`,
      );
    }
    if (!/text\/css|stylesheet/i.test(type) && !/[{:;]|@charset|@import/.test(body.slice(0, 500))) {
      throw new Error(`CSS ${cssUrl} does not look like CSS (type=${type})`);
    }
  }
}

/** Exact /p/<slug> without launch cookie must render the Share Page. */
async function expectSharePage(url) {
  const deadline = Date.now() + 30_000;
  let lastFailure = 'no attempt made';

  while (Date.now() < deadline) {
    try {
      const response = await fetch(url, {
        signal: AbortSignal.timeout(10_000),
        redirect: 'manual',
      });
      const html = await response.text();

      if (
        response.status === 200 &&
        /Open Application|Application unavailable|Shared with you/i.test(html)
      ) {
        return;
      }

      lastFailure = `status ${response.status}; missing Share Page markers`;
    } catch (error) {
      lastFailure = error instanceof Error ? error.message : String(error);
    }

    await delay(1_000);
  }

  throw new Error(
    `Expected Share Page HTML from ${url} within 30s; last failure: ${lastFailure}.`,
  );
}

async function httpJson(method, url) {
  const response = await fetch(url, {
    method,
    signal: AbortSignal.timeout(30_000),
  });

  if (!response.ok) {
    throw new Error(`${method} ${url} failed with status ${response.status}.`);
  }

  return response.json();
}

function stopSpawned(child) {
  if (!child || child.exitCode !== null) {
    return;
  }

  if (process.platform === 'win32') {
    spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], {
      stdio: 'ignore',
    });
  } else {
    child.kill('SIGTERM');
  }
}

function delay(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

async function cleanupDeployment() {
  if (!deploymentId || keepDeployment) {
    return;
  }

  try {
    await httpJson('DELETE', `${apiUrl}/deploy/${deploymentId}`);
    console.log(`Cleaned up deployment ${deploymentId}.`);
  } catch (error) {
    console.warn(
      `Could not delete deployment ${deploymentId}: ${
        error instanceof Error ? error.message : error
      }`,
    );
  }
}

try {
  await main();
  process.exitCode = 0;
} catch (error) {
  console.error('');
  console.error(
    `SMOKE TEST FAILED: ${error instanceof Error ? error.message : error}`,
  );
  process.exitCode = 1;
} finally {
  await cleanupDeployment();
  stopSpawned(spawnedFrontend);
  stopSpawned(spawnedBackend);
}
