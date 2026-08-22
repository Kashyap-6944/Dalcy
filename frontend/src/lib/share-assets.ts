/**
 * Resolve icon/cover refs for Share Pages.
 * Absolute http(s) URLs pass through; relative paths use the share asset API.
 */
export function resolveShareAssetUrl(
  shareSlug: string,
  assetRef: string | null | undefined,
): string | null {
  if (!assetRef?.trim()) return null;

  const value = assetRef.trim();

  if (/^https?:\/\//i.test(value)) {
    return value;
  }

  const base =
    process.env.NEXT_PUBLIC_DEPLOYMENT_API_BASE_URL?.replace(/\/$/, "") ??
    "/api/publy";

  return `${base}/share/${encodeURIComponent(shareSlug)}/asset?path=${encodeURIComponent(value)}`;
}

export function formatFrameworkLabel(framework: string | null | undefined): string {
  if (!framework) return "Unknown";

  const labels: Record<string, string> = {
    nextjs: "Next.js",
    "react-vite": "Vite",
    "express-vite": "Express + Vite",
    express: "Express",
    unknown: "Unknown",
    nestjs: "NestJS",
    fastify: "Fastify",
    fastapi: "FastAPI",
    flask: "Flask",
  };

  return labels[framework] ?? framework;
}
