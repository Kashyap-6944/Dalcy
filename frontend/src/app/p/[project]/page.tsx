import type { Metadata } from "next";
import Link from "next/link";
import { SharePageView } from "@/components/share/SharePageView";
import { resolveShareAssetUrl } from "@/lib/share-assets";
import { fetchShareServer } from "@/lib/share-server";
import { resolveShareUrl } from "@/lib/share-url";

type PageProps = {
  params: Promise<{ project: string }>;
};

function siteOrigin(): string {
  return (
    process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, "") ||
    process.env.PUBLIC_APP_BASE_URL?.replace(/\/$/, "") ||
    "http://localhost:3000"
  );
}

export async function generateMetadata({
  params,
}: PageProps): Promise<Metadata> {
  const { project: raw } = await params;
  const slug = decodeURIComponent(raw ?? "").toLowerCase();
  const share = await fetchShareServer(slug);

  if (!share) {
    return {
      title: "Share not found · Publy",
      description: "This project has not been published yet.",
    };
  }

  const { project } = share;
  const title = project.displayTitle || project.name;
  const description =
    project.displayDescription || "Open this application on Publy.";
  const pageUrl =
    resolveShareUrl(project.shareSlug, project.publicUrl ?? project.shareUrl) ??
    `${siteOrigin()}/p/${project.shareSlug}`;
  const imageRef =
    resolveShareAssetUrl(project.shareSlug, project.cover) ||
    resolveShareAssetUrl(project.shareSlug, project.icon);

  const absoluteImage = imageRef
    ? imageRef.startsWith("http")
      ? imageRef
      : `${siteOrigin()}${imageRef.startsWith("/") ? "" : "/"}${imageRef}`
    : undefined;

  return {
    title: `${title} · Publy`,
    description,
    openGraph: {
      title,
      description,
      url: pageUrl,
      siteName: "Publy",
      type: "website",
      ...(absoluteImage
        ? { images: [{ url: absoluteImage, alt: title }] }
        : {}),
    },
    twitter: {
      card: absoluteImage ? "summary_large_image" : "summary",
      title,
      description,
      ...(absoluteImage ? { images: [absoluteImage] } : {}),
    },
  };
}

/**
 * Canonical Share Page at /p/<project>.
 * Metadata-only — Open Application sets a launch cookie, then middleware
 * rewrites to the internal app proxy (no duplicated deploy logic).
 */
export default async function ProjectSharePage({ params }: PageProps) {
  const { project: raw } = await params;
  const slug = decodeURIComponent(raw ?? "").toLowerCase();

  if (!slug) {
    return (
      <ShareEmpty
        title="Share not found"
        body="This share link is invalid."
      />
    );
  }

  const share = await fetchShareServer(slug);

  if (!share) {
    return (
      <ShareEmpty
        title="Share not found"
        body="This project has not been published yet."
      />
    );
  }

  return (
    <SharePageView
      project={share.project}
      deployment={share.deployment}
      targetUrl={share.targetUrl}
      published={share.published}
    />
  );
}

function ShareEmpty({ title, body }: { title: string; body: string }) {
  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-[var(--bg)] px-6">
      <div className="pointer-events-none absolute inset-0 bg-glow" />
      <div className="pointer-events-none absolute inset-0 bg-grid opacity-50" />
      <div className="relative z-10 mx-auto w-full max-w-md text-center">
        <Link href="/" className="mb-8 inline-flex items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-br from-[#5b8def] to-[#3d6fd4]">
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
              <path
                d="M3 7h8M7 3l4 4-4 4"
                stroke="white"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </div>
          <span className="text-[15px] font-semibold text-zinc-100">Publy</span>
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight text-zinc-50">
          {title}
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-zinc-400">{body}</p>
      </div>
    </div>
  );
}
