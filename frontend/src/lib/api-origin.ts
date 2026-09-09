/**
 * Server-side origin of the Publy API.
 *
 * Browser traffic stays same-origin via /api/publy. This value is only used
 * by Next.js server code (SSR, proxy routes, WS rewrites at build time).
 */
export function apiOrigin(): string {
  return (process.env.PUBLY_API_ORIGIN ?? "http://localhost:4000").replace(
    /\/$/,
    "",
  );
}
