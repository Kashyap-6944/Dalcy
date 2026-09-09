/**
 * Regression: proxied Location/Refresh headers must stay under /p/<slug>.
 *
 * Run: npm run test:proxy-redirects
 */
import assert from "node:assert/strict";
import {
  applyPublicPathResponseHeaders,
  publicBasePath,
  rewriteHtmlForPublicPath,
  rewriteLocationHeader,
  rewriteRefreshHeader,
  toPublicPath,
} from "../frontend/src/lib/proxy-html-rewrite.ts";

const slug = "hospital-management";
const base = publicBasePath(slug);
const origin = "http://localhost:3000";

assert.equal(base, "/p/hospital-management");

// Relative redirects
assert.equal(
  rewriteLocationHeader("/login?role=student", slug),
  "/p/hospital-management/login?role=student",
);
assert.equal(
  rewriteLocationHeader("/dashboard", slug),
  "/p/hospital-management/dashboard",
);
assert.equal(
  rewriteLocationHeader("/api/auth/callback?x=1", slug),
  "/p/hospital-management/api/auth/callback?x=1",
);
assert.equal(
  rewriteLocationHeader("/login?role=student&next=%2Fdashboard", slug),
  "/p/hospital-management/login?role=student&next=%2Fdashboard",
);

// Already prefixed / external / special schemes
assert.equal(
  rewriteLocationHeader("/p/hospital-management/login", slug),
  "/p/hospital-management/login",
);
assert.equal(
  rewriteLocationHeader("https://example.com/login", slug, origin),
  "https://example.com/login",
);
assert.equal(rewriteLocationHeader("mailto:a@b.com", slug), "mailto:a@b.com");

// Loopback absolute → public path (relative Location preferred without origin)
assert.equal(
  rewriteLocationHeader("http://127.0.0.1:5000/login?role=student", slug),
  "/p/hospital-management/login?role=student",
);
assert.equal(
  rewriteLocationHeader(
    "http://127.0.0.1:5000/login?role=student",
    slug,
    origin,
  ),
  "http://localhost:3000/p/hospital-management/login?role=student",
);

// Same public origin absolute
assert.equal(
  rewriteLocationHeader("http://localhost:3000/login", slug, origin),
  "http://localhost:3000/p/hospital-management/login",
);

assert.equal(
  rewriteRefreshHeader("0;url=/login?role=student", slug),
  "0;url=/p/hospital-management/login?role=student",
);

const headers = applyPublicPathResponseHeaders(
  new Headers({
    location: "/login?role=student",
    refresh: "0;url=/dashboard",
  }),
  slug,
  origin,
);
assert.equal(headers.get("location"), "/p/hospital-management/login?role=student");
assert.equal(
  headers.get("refresh"),
  "0;url=/p/hospital-management/dashboard",
);

// HTML form action + anchor
const html = rewriteHtmlForPublicPath(
  `<!doctype html><html><head></head><body>
  <a href="/dashboard">Dash</a>
  <form method="POST" action="/login"><button>Go</button></form>
  <meta http-equiv="refresh" content="0;url=/login?role=student">
</body></html>`,
  slug,
);
assert.match(html, /href="\/p\/hospital-management\/dashboard"/);
assert.match(html, /action="\/p\/hospital-management\/login"/);
assert.match(
  html,
  /content="0;url=\/p\/hospital-management\/login\?role=student"/,
);

assert.equal(toPublicPath("/login?role=student", base), `${base}/login?role=student`);

console.log("proxy-redirects regression lock: PASS");
