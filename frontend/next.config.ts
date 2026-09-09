import type { NextConfig } from "next";

// Socket.IO / WebSocket upgrades cannot pass through the App Router fetch()
// proxy (Next.js ends upgrade requests that match App routes). External
// rewrites use Next's http-proxy including `proxy.ws`.
//
// HTTP HTML still goes through middleware → /internal/app-proxy so SPA
// rewriting is unchanged. These rewrites apply to leftover /p/<slug>/...
// requests — primarily WebSocket upgrades, which skip App route matching.
const apiOrigin = (
  process.env.PUBLY_API_ORIGIN ?? "http://localhost:4000"
).replace(/\/$/, "");

const nextConfig: NextConfig = {
  output: "standalone",
  // Socket.IO's Engine.IO handshake is `/socket.io/?EIO=...`.
  // Next's default trailing-slash redirect turns that into `/socket.io`
  // which Express cannot GET. Leave path slashes to the origin app.
  skipTrailingSlashRedirect: true,

  async rewrites() {
    return {
      fallback: [
        {
          source: "/p/:slug/socket.io",
          destination: `${apiOrigin}/proxy/:slug/socket.io`,
        },
        {
          source: "/p/:slug/socket.io/:path*",
          destination: `${apiOrigin}/proxy/:slug/socket.io/:path*`,
        },
        {
          source: "/p/:slug/:first",
          destination: `${apiOrigin}/proxy/:slug/:first`,
        },
        {
          source: "/p/:slug/:first/:path*",
          destination: `${apiOrigin}/proxy/:slug/:first/:path*`,
        },
      ],
    };
  },
};

export default nextConfig;
