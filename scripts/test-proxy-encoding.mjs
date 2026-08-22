/**
 * Regression lock: fetch()-based proxy must never forward Content-Encoding.
 *
 * Run: node scripts/test-proxy-encoding.mjs
 */
import assert from "node:assert/strict";

/** Mirrors frontend/src/lib/proxy-fetch-headers.ts (kept in sync for Node smoke). */
function sanitizeFetchProxyResponseHeaders(upstream) {
  const HOP = new Set([
    "connection",
    "keep-alive",
    "proxy-authenticate",
    "proxy-authorization",
    "te",
    "trailers",
    "transfer-encoding",
    "upgrade",
    "host",
    "content-length",
  ]);
  const headers = new Headers();
  upstream.forEach((value, key) => {
    if (!HOP.has(key.toLowerCase())) {
      headers.set(key, value);
    }
  });
  headers.delete("content-encoding");
  headers.delete("content-length");
  return headers;
}

function hasUnsafeContentEncoding(headers) {
  const encoding = headers.get("content-encoding");
  if (!encoding) return false;
  return encoding
    .split(",")
    .map((part) => part.trim().toLowerCase())
    .some((part) => part === "gzip" || part === "br" || part === "deflate");
}

// Simulated upstream: gzip header + already-decoded CSS body (fetch behavior).
const upstream = new Headers({
  "content-type": "text/css",
  "content-encoding": "gzip",
  "content-length": "123",
  etag: 'W/"test"',
});

const sanitized = sanitizeFetchProxyResponseHeaders(upstream);

assert.equal(sanitized.get("content-type"), "text/css");
assert.equal(sanitized.get("etag"), 'W/"test"');
assert.equal(sanitized.get("content-encoding"), null);
assert.equal(sanitized.get("content-length"), null);
assert.equal(hasUnsafeContentEncoding(sanitized), false);
assert.equal(hasUnsafeContentEncoding(upstream), true);

console.log("proxy-encoding regression lock: PASS");
