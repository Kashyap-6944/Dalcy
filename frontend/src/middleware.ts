import { NextResponse, type NextRequest } from "next/server";
import {
  readOriginProxySlug,
  shareLaunchCookieName,
} from "@/lib/share-launch";

/**
 * /p/<slug> routing:
 *   exact /p/<slug>, no launch cookie → Share Page
 *   launch cookie OR nested path → internal app proxy
 *   /p/<slug>/ with cookie → app root (SPA boot script + <base href>)
 *
 * Also proxies root Vite assets (/assets/*, /favicon.svg) and Socket.IO
 * (/socket.io) when a launch cookie is present.
 *
 * WebSocket upgrades must NOT be rewritten to the App Router fetch proxy —
 * Next.js ends upgrades that match App routes. Leave them for next.config
 * fallback rewrites (http-proxy including proxy.ws).
 */
export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (isProtectedAppPath(pathname) && !request.cookies.get("publy_session")?.value) {
    const login = request.nextUrl.clone();
    login.pathname = "/login";
    login.search = "";
    login.searchParams.set("next", pathname);
    return NextResponse.redirect(login);
  }

  if (isWebSocketUpgrade(request)) {
    if (isRootRealtimePath(pathname)) {
      const slug = readOriginProxySlugFrom(request);
      if (slug) {
        const rewriteUrl = request.nextUrl.clone();
        rewriteUrl.pathname = `/p/${encodeURIComponent(slug)}${pathname}`;
        return NextResponse.rewrite(rewriteUrl);
      }
    }
    return NextResponse.next();
  }

  if (isRootAppAssetPath(pathname) || isRootRealtimePath(pathname)) {
    const slug = readOriginProxySlugFrom(request);
    if (slug) {
      const rewriteUrl = request.nextUrl.clone();
      rewriteUrl.pathname = `/internal/app-proxy/${encodeURIComponent(slug)}${pathname}`;
      return NextResponse.rewrite(rewriteUrl);
    }
    return NextResponse.next();
  }

  const match = pathname.match(/^\/p\/([^/]+)(\/.*)?$/);
  if (!match) {
    return NextResponse.next();
  }

  const slug = decodeURIComponent(match[1] ?? "").toLowerCase();
  if (!slug) {
    return NextResponse.next();
  }

  const rest = match[2] ?? "";
  const isTrailingSlashRoot = rest === "/";
  const hasNestedPath = Boolean(rest && rest !== "/");
  const launched =
    request.cookies.get(shareLaunchCookieName(slug))?.value === "1";

  // /p/slug/ without launch → canonicalize to Share Page.
  if (isTrailingSlashRoot && !launched) {
    const shareUrl = request.nextUrl.clone();
    shareUrl.pathname = `/p/${encodeURIComponent(slug)}`;
    return NextResponse.redirect(shareUrl);
  }

  // Exact /p/slug without launch → Share Page.
  if (!hasNestedPath && !isTrailingSlashRoot && !launched) {
    return NextResponse.next();
  }

  const rewriteUrl = request.nextUrl.clone();
  const suffix = hasNestedPath ? rest : "";
  rewriteUrl.pathname = `/internal/app-proxy/${encodeURIComponent(slug)}${suffix}`;
  return NextResponse.rewrite(rewriteUrl);
}

function isWebSocketUpgrade(request: NextRequest): boolean {
  return request.headers.get("upgrade")?.toLowerCase() === "websocket";
}

function isRootRealtimePath(pathname: string): boolean {
  return (
    pathname === "/socket.io" ||
    pathname.startsWith("/socket.io/") ||
    pathname === "/engine.io" ||
    pathname.startsWith("/engine.io/")
  );
}

function isRootAppAssetPath(pathname: string): boolean {
  return (
    pathname.startsWith("/assets/") ||
    pathname === "/favicon.svg" ||
    pathname === "/vite.svg" ||
    pathname === "/robots.txt" ||
    pathname === "/manifest.webmanifest" ||
    pathname === "/manifest.json"
  );
}

function readOriginProxySlugFrom(request: NextRequest): string | null {
  return readOriginProxySlug({
    pathname: request.nextUrl.pathname,
    origin: request.nextUrl.origin,
    referer: request.headers.get("referer"),
    cookies: request.cookies.getAll(),
  });
}

function isProtectedAppPath(pathname: string): boolean {
  return (
    pathname === "/dashboard" ||
    pathname.startsWith("/dashboard/") ||
    pathname === "/publish" ||
    pathname.startsWith("/publish/") ||
    pathname.startsWith("/deploy/") ||
    pathname === "/admin" ||
    pathname.startsWith("/admin/")
  );
}

export const config = {
  matcher: [
    "/dashboard",
    "/dashboard/:path*",
    "/publish",
    "/publish/:path*",
    "/deploy/:path*",
    "/admin",
    "/admin/:path*",
    "/p/:path*",
    "/socket.io",
    "/socket.io/",
    "/socket.io/:path*",
    "/engine.io",
    "/engine.io/",
    "/engine.io/:path*",
    "/assets/:path*",
    "/favicon.svg",
    "/vite.svg",
    "/robots.txt",
    "/manifest.webmanifest",
    "/manifest.json",
  ],
};
