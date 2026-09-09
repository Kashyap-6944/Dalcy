/**
 * Regression lock: Vite/React SPAs must route under /p/<slug>/ without
 * app-level basename or Vite base changes.
 *
 * Run: npm run test:spa-routing
 */
import assert from "node:assert/strict";
import vm from "node:vm";
import {
  buildBootScript,
  publicBasePath,
  rewriteHtmlForPublicPath,
  rewriteJsAssetPaths,
  toAppPath,
  toPublicPath,
} from "../frontend/src/lib/proxy-html-rewrite.ts";
import {
  readOriginProxySlug,
  SHARE_ACTIVE_COOKIE,
  SHARE_LAUNCH_COOKIE_PREFIX,
} from "../frontend/src/lib/share-launch.ts";

const slug = "app-60327074";
const base = publicBasePath(slug);

assert.equal(base, "/p/app-60327074");

// --- path mapping (what React Router / Vue Router must see) ---

assert.equal(toAppPath("/p/app-60327074", base), "/");
assert.equal(toAppPath("/p/app-60327074/", base), "/");
assert.equal(toAppPath("/p/app-60327074/dashboard", base), "/dashboard");
assert.equal(toAppPath("/p/app-60327074/projects", base), "/projects");
assert.equal(toAppPath("/p/app-60327074/analytics", base), "/analytics");
assert.equal(toAppPath("/p/app-60327074/settings", base), "/settings");
assert.equal(toAppPath("/dashboard", base), "/dashboard");

assert.equal(toPublicPath("/", base), "/p/app-60327074/");
assert.equal(toPublicPath("/dashboard", base), "/p/app-60327074/dashboard");
assert.equal(toPublicPath("/projects", base), "/p/app-60327074/projects");
assert.equal(
  toPublicPath("/p/app-60327074/dashboard", base),
  "/p/app-60327074/dashboard",
);
assert.equal(toPublicPath("dashboard", base), "dashboard");
assert.equal(
  toPublicPath("https://cdn.example/app.js", base),
  "https://cdn.example/app.js",
);

// Catch-all Navigate-to-/ must not fire: public nested URL maps to the
// route path the SPA declared, not the Publy prefix.
assert.notEqual(toAppPath("/p/app-60327074/dashboard", base), "/p/app-60327074/dashboard");
assert.notEqual(toAppPath("/p/app-60327074/dashboard", base), "/");

// --- HTML rewrite ---

const upstream = `<!doctype html>
<html>
  <head>
    <link rel="icon" href="/favicon.svg" />
    <script type="module" crossorigin src="/assets/index-DWZH9gSs.js"></script>
    <link rel="stylesheet" crossorigin href="/assets/index-D5MJnnz0.css">
  </head>
  <body>
    <div id="root"></div>
  </body>
</html>`;

const rewritten = rewriteHtmlForPublicPath(upstream, slug);

assert.match(rewritten, /<base href="\/p\/app-60327074\/">/);
assert.match(rewritten, /Location\.prototype/);
assert.match(rewritten, /history\.pushState/);
assert.match(rewritten, /masked/);
assert.match(rewritten, /href="\/p\/app-60327074\/assets\/index-D5MJnnz0\.css"/);
assert.match(rewritten, /src="\/p\/app-60327074\/assets\/index-DWZH9gSs\.js"/);
assert.match(rewritten, /href="\/p\/app-60327074\/favicon\.svg"/);
assert.doesNotMatch(
  rewritten,
  /<script type="module"[^>]*\scrossorigin/,
);
assert.doesNotMatch(
  rewritten,
  /<link rel="stylesheet"[^>]*\scrossorigin/,
);
assert.equal(rewritten.includes('src="/assets/'), false);

const js = rewriteJsAssetPaths(
  `import("/assets/chunk.js"); const x = "/assets/index.css";`,
  slug,
);
assert.equal(
  js,
  `import("/p/app-60327074/assets/chunk.js"); const x = "/p/app-60327074/assets/index.css";`,
);

// --- boot script: virtual pathname + history fence ---

function runBoot(startHref: string) {
  class FakeLocation {
    constructor(href) {
      this._url = new URL(href);
    }
    get href() {
      return this._url.href;
    }
    get origin() {
      return this._url.origin;
    }
    get search() {
      return this._url.search;
    }
    get hash() {
      return this._url.hash;
    }
  }
  Object.defineProperty(FakeLocation.prototype, "pathname", {
    configurable: true,
    enumerable: true,
    get() {
      return this._url.pathname;
    },
  });

  const location = new FakeLocation(startHref);
  const history = {
    state: null,
    pushState(state, _title, url) {
      this.state = state;
      if (url != null && url !== "") {
        location._url = new URL(String(url), location._url);
      }
    },
    replaceState(state, _title, url) {
      this.state = state;
      if (url != null && url !== "") {
        location._url = new URL(String(url), location._url);
      }
    },
  };

  class FakeDocument {
    constructor() {
      this.baseEl = { tagName: "BASE" };
      this.clicks = [];
    }
    querySelector(sel) {
      return sel === "base" ? this.baseEl : null;
    }
    addEventListener(type, fn, capture) {
      this.clicks.push({ type, fn, capture });
    }
  }
  Object.defineProperty(FakeDocument.prototype, "querySelector", {
    configurable: true,
    writable: true,
    value: FakeDocument.prototype.querySelector,
  });

  const document = new FakeDocument();
  function FakeWebSocket(url) {
    this.url = String(url);
  }
  const sandbox = {
    Location: FakeLocation,
    Document: FakeDocument,
    URL,
    location,
    history,
    document,
    WebSocket: FakeWebSocket,
  };
  const context = vm.createContext(sandbox);
  context.window = context;
  context.globalThis = context;

  vm.runInContext(buildBootScript(base), context);

  return { location, history, document, FakeDocument, context };
}

const initial = runBoot("http://localhost:3000/p/app-60327074/");
assert.equal(initial.location.pathname, "/", "A: GET /p/<slug>/ → app sees /");
assert.equal(initial.location._url.pathname, "/p/app-60327074/");
assert.equal(initial.history.state?.masked?.pathname, "/");
assert.equal(
  initial.document.querySelector("base"),
  null,
  "Vue Router must not read <base href> as createWebHistory() base",
);

initial.history.pushState({}, "", "/dashboard");
assert.equal(
  initial.location._url.pathname,
  "/p/app-60327074/dashboard",
  "C: client-side nav writes the public nested URL",
);
assert.equal(
  initial.location.pathname,
  "/dashboard",
  "C: React Router still matches /dashboard",
);
assert.equal(
  initial.history.state?.masked?.pathname,
  "/dashboard",
  "C: React Router 7 history.state.masked is /dashboard",
);

const nested = runBoot("http://localhost:3000/p/app-60327074/dashboard");
assert.equal(
  nested.location.pathname,
  "/dashboard",
  "D/E: direct nested URL and refresh match /dashboard, not catch-all /",
);
assert.equal(nested.location._url.pathname, "/p/app-60327074/dashboard");
assert.equal(nested.history.state?.masked?.pathname, "/dashboard");

const projects = runBoot("http://localhost:3000/p/app-60327074/projects");
assert.equal(projects.location.pathname, "/projects", "F: /projects");

const rootNoSlash = runBoot("http://localhost:3000/p/app-60327074");
assert.equal(rootNoSlash.location._url.pathname, "/p/app-60327074/");
assert.equal(rootNoSlash.location.pathname, "/");

// Engine.IO builds ws:// URLs. ws origin !== http origin, but it is the same page.
const wsBoot = runBoot("http://localhost:3000/p/app-60327074/");
const WrappedWS = wsBoot.context.WebSocket;
const engineIoWs = new WrappedWS(
  "ws://localhost:3000/socket.io/?EIO=4&transport=websocket",
);
assert.equal(
  engineIoWs.url,
  "ws://localhost:3000/p/app-60327074/socket.io/?EIO=4&transport=websocket",
  "ws:// Socket.IO URLs must be prefixed under /p/<slug>",
);
const otherHost = new WrappedWS("ws://example.com/socket.io/?EIO=4");
assert.equal(
  otherHost.url,
  "ws://example.com/socket.io/?EIO=4",
  "cross-host WebSockets stay unchanged",
);
assert.match(
  String(wsBoot.document.cookie || ""),
  new RegExp(`${SHARE_ACTIVE_COOKIE}=app-60327074`),
  "boot script marks the active public app for origin /socket.io",
);

function runBootWithNetwork(startHref: string) {
  class FakeLocation {
    _url: URL;
    constructor(href: string) {
      this._url = new URL(href);
    }
    get href() {
      return this._url.href;
    }
    get origin() {
      return this._url.origin;
    }
    get host() {
      return this._url.host;
    }
    get protocol() {
      return this._url.protocol;
    }
    get search() {
      return this._url.search;
    }
    get hash() {
      return this._url.hash;
    }
  }
  Object.defineProperty(FakeLocation.prototype, "pathname", {
    configurable: true,
    enumerable: true,
    get() {
      return (this as FakeLocation)._url.pathname;
    },
  });

  const location = new FakeLocation(startHref);
  const history = {
    state: null as Record<string, unknown> | null,
    pushState(state: Record<string, unknown>, _title: string, url?: string) {
      this.state = state;
      if (url != null && url !== "") {
        location._url = new URL(String(url), location._url);
      }
    },
    replaceState(state: Record<string, unknown>, _title: string, url?: string) {
      this.state = state;
      if (url != null && url !== "") {
        location._url = new URL(String(url), location._url);
      }
    },
  };

  const document = {
    cookie: "",
    baseEl: { tagName: "BASE" },
    querySelector(sel: string) {
      return sel === "base" ? this.baseEl : null;
    },
    addEventListener() {},
  };

  const fetchUrls: string[] = [];
  function FakeXHR(this: { url?: string; method?: string }) {
    this.url = undefined;
    this.method = undefined;
  }
  FakeXHR.prototype.open = function (
    this: { url?: string; method?: string },
    method: string,
    url: string,
  ) {
    this.method = method;
    this.url = url;
  };

  function FakeWebSocket(this: { url: string }, url: string) {
    this.url = String(url);
  }

  const sandbox = {
    Location: FakeLocation,
    Document: { prototype: { querySelector: document.querySelector } },
    URL,
    location,
    history,
    document,
    WebSocket: FakeWebSocket,
    XMLHttpRequest: FakeXHR,
    fetch(input: string) {
      fetchUrls.push(String(input));
      return Promise.resolve({ ok: true });
    },
  };
  const context = vm.createContext(sandbox);
  context.window = context;
  context.globalThis = context;
  Object.defineProperty(context.Document.prototype, "querySelector", {
    configurable: true,
    writable: true,
    value: document.querySelector.bind(document),
  });

  vm.runInContext(buildBootScript(base), context);
  return { location, history, document, context, fetchUrls, FakeXHR };
}

const apiBoot = runBootWithNetwork("http://localhost:3000/p/app-60327074/login");
const xhr = new apiBoot.context.XMLHttpRequest();
xhr.open("POST", "/api/auth/login");
assert.equal(
  xhr.url,
  "/p/app-60327074/api/auth/login",
  "axios-style absolute /api path must be prefixed under /p/<slug>",
);

xhr.open("POST", "http://127.0.0.1:5000/api/auth/login");
assert.equal(
  xhr.url,
  "http://localhost:3000/p/app-60327074/api/auth/login",
  "hardcoded loopback API baseURL must be remapped onto the public proxy",
);

xhr.open("POST", "http://localhost:5000/api/auth/register");
assert.equal(
  xhr.url,
  "http://localhost:3000/p/app-60327074/api/auth/register",
  "localhost:<backend-port> API calls must use the public path",
);

xhr.open("GET", "https://cdn.example.com/v1/data");
assert.equal(
  xhr.url,
  "https://cdn.example.com/v1/data",
  "external API hosts must not be rewritten",
);

apiBoot.context.fetch("/api/hello");
assert.equal(
  apiBoot.fetchUrls.at(-1),
  "/p/app-60327074/api/hello",
  "fetch(/api/...) must be prefixed under /p/<slug>",
);

assert.equal(
  readOriginProxySlug({
    pathname: "/socket.io/",
    origin: "http://localhost:3001",
    referer: "http://localhost:3001/p/app-9162cd66/",
    cookies: [
      { name: `${SHARE_LAUNCH_COOKIE_PREFIX}app-6bf15ccf`, value: "1" },
      { name: `${SHARE_LAUNCH_COOKIE_PREFIX}app-9162cd66`, value: "1" },
    ],
  }),
  "app-9162cd66",
  "origin /socket.io follows Referer, not the first launch cookie",
);
assert.equal(
  readOriginProxySlug({
    pathname: "/socket.io/",
    origin: "http://localhost:3001",
    referer: null,
    cookies: [
      { name: `${SHARE_LAUNCH_COOKIE_PREFIX}app-6bf15ccf`, value: "1" },
      { name: SHARE_ACTIVE_COOKIE, value: "app-9162cd66" },
    ],
  }),
  "app-9162cd66",
  "origin /socket.io follows the active project cookie when Referer is absent",
);
assert.equal(
  readOriginProxySlug({
    pathname: "/socket.io/",
    origin: "http://localhost:3001",
    referer: null,
    cookies: [
      { name: `${SHARE_LAUNCH_COOKIE_PREFIX}app-6bf15ccf`, value: "1" },
      { name: `${SHARE_LAUNCH_COOKIE_PREFIX}app-9162cd66`, value: "1" },
    ],
  }),
  null,
  "ambiguous launch cookies must not pick a random project",
);

console.log("spa-routing regression lock: PASS");
