/**
 * Headless Chrome check: PulseBoard routes must render through /p/<slug>.
 *
 * Usage:
 *   node scripts/verify-spa-browser.mjs [slug]
 */
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const slug = (process.argv[2] ?? "app-60327074").toLowerCase();
const origin = (process.env.PUBLIC_APP_BASE_URL ?? "http://localhost:3000").replace(
  /\/$/,
  "",
);
const chromePath =
  process.env.CHROME_PATH ??
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";

const routes = [
  {
    label: "A initial /",
    path: `/p/${slug}`,
    expect: "Run product ops from a single, calm dashboard.",
  },
  {
    label: "D direct /dashboard",
    path: `/p/${slug}/dashboard`,
    expect: "Revenue (MTD)",
  },
  {
    label: "F direct /projects",
    path: `/p/${slug}/projects`,
    expect: "Track delivery progress across the portfolio.",
  },
  {
    label: "direct /analytics",
    path: `/p/${slug}/analytics`,
    expect: ["Fetching analytics series", "Analytics unavailable", "Monthly"],
  },
  {
    label: "direct /settings",
    path: `/p/${slug}/settings`,
    expect: "Workspace profile",
  },
];

async function main() {
  const profile = await mkdtemp(path.join(os.tmpdir(), "publy-chrome-"));
  const port = 9223;
  const child = spawn(
    chromePath,
    [
      "--headless=new",
      "--disable-gpu",
      "--no-first-run",
      "--no-default-browser-check",
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${profile}`,
      "about:blank",
    ],
    { stdio: "ignore" },
  );

  try {
    const pageWs = await waitForPageWs(port);
    const cdp = await Cdp.connect(pageWs);

    await cdp.send("Network.enable");
    await cdp.send("Page.enable");
    await cdp.send("Runtime.enable");
    await cdp.send("Network.setCookie", {
      name: `publy_launch_${slug}`,
      value: "1",
      url: origin,
      path: "/",
    });

    for (const route of routes) {
      await goto(cdp, `${origin}${route.path}`);
      const text = await waitForText(cdp, route.expect, 15_000);
      const href = await evaluate(cdp, "location.href");
      const virtualPath = await evaluate(cdp, "location.pathname");
      console.log(`ok  ${route.label}`);
      console.log(`    href=${href}`);
      console.log(`    virtualPath=${virtualPath}`);
      console.log(`    saw=${JSON.stringify(text.slice(0, 80))}`);
    }

    // C: client-side click Dashboard from the home page
    await goto(cdp, `${origin}/p/${slug}`);
    await waitForText(cdp, "Run product ops from a single, calm dashboard.", 15_000);
    await evaluate(
      cdp,
      `(() => {
        const link = [...document.querySelectorAll('a')].find((a) =>
          /dashboard/i.test(a.textContent || '')
        );
        if (!link) throw new Error('Dashboard link not found');
        link.click();
        return link.getAttribute('href');
      })()`,
    );
    const afterClick = await waitForText(cdp, "Revenue (MTD)", 15_000);
    const clickHref = await evaluate(cdp, "location.href");
    const clickPath = await evaluate(cdp, "location.pathname");
    if (!String(clickHref).includes(`/p/${slug}/dashboard`)) {
      throw new Error(`C: expected address bar /p/${slug}/dashboard, got ${clickHref}`);
    }
    console.log("ok  C click Dashboard");
    console.log(`    href=${clickHref}`);
    console.log(`    virtualPath=${clickPath}`);
    console.log(`    saw=${JSON.stringify(afterClick.slice(0, 80))}`);

    const sidebar = [
      { label: "Projects", expect: "Track delivery progress across the portfolio." },
      { label: "Analytics", expect: ["Fetching analytics series", "Analytics unavailable", "Monthly"] },
      { label: "Settings", expect: "Workspace profile" },
      { label: "Overview", expect: "Run product ops from a single, calm dashboard." },
    ];
    for (const item of sidebar) {
      await evaluate(
        cdp,
        `(() => {
          const link = [...document.querySelectorAll('a')].find((a) =>
            (a.textContent || '').trim() === ${JSON.stringify(item.label)}
          );
          if (!link) throw new Error(${JSON.stringify(item.label + " link not found")});
          link.click();
          return link.getAttribute("href");
        })()`,
      );
      await waitForText(cdp, item.expect, 15_000);
      console.log(`ok  sidebar click ${item.label} href=${await evaluate(cdp, "location.href")}`);
    }

    // E: refresh on nested route
    await evaluate(
      cdp,
      `(() => {
        const link = [...document.querySelectorAll('a')].find((a) =>
          /dashboard/i.test(a.textContent || '')
        );
        if (!link) throw new Error('Dashboard link not found before refresh');
        link.click();
        return true;
      })()`,
    );
    await waitForText(cdp, "Revenue (MTD)", 15_000);
    const reloaded = cdp.wait("Page.loadEventFired");
    await cdp.send("Page.reload", { ignoreCache: true });
    await Promise.race([reloaded, delay(10_000)]);
    await waitForText(cdp, "Revenue (MTD)", 20_000);
    const refreshHref = await evaluate(cdp, "location.href");
    const refreshPath = await evaluate(cdp, "location.pathname");
    if (!String(refreshHref).includes(`/p/${slug}/dashboard`)) {
      throw new Error(`E: refresh href ${refreshHref}`);
    }
    console.log("ok  E refresh /dashboard");
    console.log(`    href=${refreshHref}`);
    console.log(`    virtualPath=${refreshPath}`);

    await cdp.close();
    console.log("");
    console.log("SPA browser verification: PASS");
  } finally {
    child.kill();
    await delay(500);
    await rm(profile, { recursive: true, force: true }).catch(() => {});
  }
}

async function waitForPageWs(port) {
  const deadline = Date.now() + 20_000;
  let last = "no attempt";
  while (Date.now() < deadline) {
    try {
      const created = await fetch(`http://127.0.0.1:${port}/json/new?about:blank`);
      if (created.ok) {
        const target = await created.json();
        if (target.webSocketDebuggerUrl) return target.webSocketDebuggerUrl;
      }
      const response = await fetch(`http://127.0.0.1:${port}/json/list`);
      const targets = await response.json();
      const page = targets.find(
        (t) =>
          t.type === "page" &&
          t.webSocketDebuggerUrl &&
          !String(t.url).startsWith("chrome-extension://") &&
          !String(t.url).startsWith("chrome://"),
      );
      if (page) return page.webSocketDebuggerUrl;
      last = `targets=${targets.map((t) => t.url).join(",")}`;
    } catch (error) {
      last = error instanceof Error ? error.message : String(error);
    }
    await delay(200);
  }
  throw new Error(`Chrome DevTools not ready: ${last}`);
}

async function goto(cdp, url) {
  const loaded = cdp.wait("Page.loadEventFired");
  await cdp.send("Page.navigate", { url });
  await Promise.race([loaded, delay(10_000)]);
}

async function waitForText(cdp, expect, timeoutMs) {
  const needles = Array.isArray(expect) ? expect : [expect];
  const deadline = Date.now() + timeoutMs;
  let last = "";
  while (Date.now() < deadline) {
    last = await evaluate(cdp, "document.body ? document.body.innerText : ''");
    const hit = needles.find((needle) => last.includes(needle));
    if (hit) return last;
    await delay(250);
  }
  throw new Error(
    `Timed out waiting for ${JSON.stringify(needles)}. Last text:\n${last.slice(0, 500)}`,
  );
}

async function evaluate(cdp, expression) {
  const result = await cdp.send("Runtime.evaluate", {
    expression,
    awaitPromise: true,
    returnByValue: true,
  });
  if (result.exceptionDetails) {
    throw new Error(
      result.exceptionDetails.text ||
        result.exceptionDetails.exception?.description ||
        "Runtime.evaluate failed",
    );
  }
  return result.result?.value;
}

class Cdp {
  constructor(ws) {
    this.ws = ws;
    this.seq = 0;
    this.pending = new Map();
    this.listeners = new Map();
    ws.addEventListener("message", (event) => {
      const payload = JSON.parse(String(event.data));
      if (payload.id && this.pending.has(payload.id)) {
        const { resolve, reject } = this.pending.get(payload.id);
        this.pending.delete(payload.id);
        if (payload.error) reject(new Error(payload.error.message));
        else resolve(payload.result);
        return;
      }
      if (payload.method) {
        const waiters = this.listeners.get(payload.method) ?? [];
        this.listeners.delete(payload.method);
        for (const resolve of waiters) resolve(payload.params);
      }
    });
  }

  static connect(url) {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(url);
      const cdp = new Cdp(ws);
      ws.addEventListener("open", () => resolve(cdp));
      ws.addEventListener("error", () => reject(new Error("WebSocket error")));
    });
  }

  send(method, params = {}) {
    const id = ++this.seq;
    this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
    });
  }

  wait(method) {
    return new Promise((resolve) => {
      const list = this.listeners.get(method) ?? [];
      list.push(resolve);
      this.listeners.set(method, list);
    });
  }

  close() {
    this.ws.close();
  }
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

try {
  await main();
} catch (error) {
  console.error(`SPA browser verification FAILED: ${error instanceof Error ? error.message : error}`);
  process.exitCode = 1;
}
