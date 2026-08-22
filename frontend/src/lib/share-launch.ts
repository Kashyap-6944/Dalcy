/**
 * Launch cookie — gates `/p/<slug>` between Share Page and live app proxy.
 *
 * Future: analytics (record open), password gate (set only after unlock),
 * private projects (cookie after auth), custom domains (same cookie name on host).
 */

export const SHARE_LAUNCH_COOKIE_PREFIX = "publy_launch_";

/** Last public app loaded on this origin — used to route `/socket.io` without a path prefix. */
export const SHARE_ACTIVE_COOKIE = "publy_active_project";

export function shareLaunchCookieName(shareSlug: string): string {
  return `${SHARE_LAUNCH_COOKIE_PREFIX}${shareSlug.toLowerCase()}`;
}

function cookieSecureFlag(): string {
  return typeof window !== "undefined" && window.location.protocol === "https:"
    ? "; Secure"
    : "";
}

function writeCookie(name: string, value: string, maxAgeSeconds: number) {
  if (typeof document === "undefined") return;
  document.cookie = `${name}=${value}; Path=/; Max-Age=${maxAgeSeconds}; SameSite=Lax${cookieSecureFlag()}`;
}

/** Client: mark this project as launched so middleware proxies the app root. */
export function setShareLaunchCookie(shareSlug: string, maxAgeSeconds = 60 * 60 * 8) {
  const slug = shareSlug.trim().toLowerCase();
  if (!slug) return;
  writeCookie(shareLaunchCookieName(slug), "1", maxAgeSeconds);
  writeCookie(SHARE_ACTIVE_COOKIE, encodeURIComponent(slug), maxAgeSeconds);
}

export function clearShareLaunchCookie(shareSlug: string) {
  const slug = shareSlug.trim().toLowerCase();
  if (!slug) return;
  writeCookie(shareLaunchCookieName(slug), "", 0);
}

export function slugFromPublicPath(pathname: string): string | null {
  const match = pathname.match(/^\/p\/([^/]+)/);
  if (!match?.[1]) return null;
  try {
    return decodeURIComponent(match[1]).trim().toLowerCase() || null;
  } catch {
    return null;
  }
}

/**
 * Resolve which published app owns a root-absolute Socket.IO / asset request.
 * Never pick an arbitrary launch cookie when several exist — that proxies the
 * handshake to the wrong container.
 */
export function readOriginProxySlug(input: {
  pathname: string;
  origin: string;
  referer: string | null;
  cookies: Array<{ name: string; value: string }>;
}): string | null {
  const fromPath = slugFromPublicPath(input.pathname);
  if (fromPath) return fromPath;

  if (input.referer) {
    try {
      const referer = new URL(input.referer);
      if (referer.origin === input.origin) {
        const fromReferer = slugFromPublicPath(referer.pathname);
        if (fromReferer) return fromReferer;
      }
    } catch {
      // Ignore malformed Referer.
    }
  }

  const cookieValue = (name: string) =>
    input.cookies.find((cookie) => cookie.name === name)?.value;

  const activeRaw = cookieValue(SHARE_ACTIVE_COOKIE);
  if (activeRaw) {
    try {
      const active = decodeURIComponent(activeRaw).trim().toLowerCase();
      if (active) return active;
    } catch {
      // Ignore malformed active cookie.
    }
  }

  const launchSlugs = input.cookies
    .filter(
      (cookie) =>
        cookie.name.startsWith(SHARE_LAUNCH_COOKIE_PREFIX) && cookie.value === "1",
    )
    .map((cookie) => cookie.name.slice(SHARE_LAUNCH_COOKIE_PREFIX.length))
    .filter(Boolean);

  if (launchSlugs.length === 1) return launchSlugs[0] ?? null;
  return null;
}
