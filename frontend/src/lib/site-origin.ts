/**
 * Public site origin used for metadata and SSR share URLs.
 * Runtime browser Copy/Open should still prefer window.location.origin.
 *
 * Local `next dev` / `next build` may fall back to localhost.
 * The production Docker image sets PUBLY_IMAGE=1 and bakes a real https origin.
 */
export function siteOrigin(): string {
  const raw = (
    process.env.NEXT_PUBLIC_SITE_URL ??
    process.env.PUBLY_PUBLIC_URL ??
    process.env.PUBLIC_APP_BASE_URL ??
    process.env.PUBLIC_SHARE_BASE_URL ??
    ""
  ).replace(/\/$/, "");

  if (process.env.PUBLY_IMAGE === "1") {
    if (!raw || !raw.startsWith("https://") || /localhost|127\.0\.0\.1/.test(raw)) {
      throw new Error(
        "Production Publy web image requires NEXT_PUBLIC_SITE_URL=https://<domain>.",
      );
    }
    return raw;
  }

  if (raw) {
    return raw;
  }

  return "http://localhost:3000";
}

export function publicAppUrl(shareSlug: string): string {
  return `${siteOrigin()}/p/${shareSlug}`;
}
