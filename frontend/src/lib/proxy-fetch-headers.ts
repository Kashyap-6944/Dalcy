/**
 * Headers for proxying through undici/fetch.
 *
 * INVARIANT: fetch() decompresses response bodies automatically but still
 * exposes upstream Content-Encoding. Forwarding `gzip` with a decoded body
 * makes browsers fail CSS/JS decode (unstyled blank apps). Always strip
 * content-encoding + content-length after fetch().
 */

const HOP_BY_HOP = new Set([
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

/** Outbound: prefer identity so upstream does not gzip. */
export function prepareUpstreamRequestHeaders(
  incoming: Headers,
): Headers {
  const headers = new Headers();
  incoming.forEach((value, key) => {
    if (!HOP_BY_HOP.has(key.toLowerCase())) {
      headers.set(key, value);
    }
  });
  headers.set("accept-encoding", "identity");
  return headers;
}

/** Inbound: copy upstream headers, then strip encodings unsafe after fetch(). */
export function sanitizeFetchProxyResponseHeaders(
  upstream: Headers,
): Headers {
  const headers = new Headers();
  upstream.forEach((value, key) => {
    if (!HOP_BY_HOP.has(key.toLowerCase())) {
      headers.set(key, value);
    }
  });
  headers.delete("content-encoding");
  headers.delete("content-length");
  return headers;
}

/** Test helper — true when a browser would mis-decode a fetch()-proxied body. */
export function hasUnsafeContentEncoding(headers: Headers): boolean {
  const encoding = headers.get("content-encoding");
  if (!encoding) return false;
  return encoding
    .split(",")
    .map((part) => part.trim().toLowerCase())
    .some((part) => part === "gzip" || part === "br" || part === "deflate");
}
