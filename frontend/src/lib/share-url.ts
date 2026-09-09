/**
 * Canonical public application URL through Publy's reverse proxy.
 * Prefer the current browser origin so local Copy/Open always works;
 * fall back to the API-provided absolute URL, then configured site origin.
 */
import { publicAppUrl } from "@/lib/site-origin";

export function resolveShareUrl(
  shareSlug: string | null | undefined,
  serverPublicUrl?: string | null,
): string | null {
  if (!shareSlug) {
    return serverPublicUrl ?? null;
  }

  if (typeof window !== "undefined" && window.location?.origin) {
    return `${window.location.origin}/p/${shareSlug}`;
  }

  return serverPublicUrl ?? publicAppUrl(shareSlug);
}

/** @deprecated Use resolveShareUrl — same canonical /p/<slug> URL. */
export const resolvePublicUrl = resolveShareUrl;
