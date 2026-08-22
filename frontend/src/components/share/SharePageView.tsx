"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion } from "framer-motion";
import {
  Check,
  Copy,
  ExternalLink,
  QrCode,
  RefreshCw,
} from "lucide-react";
import { resolveShare } from "@/api/shareApi";
import { Button } from "@/components/ui/Button";
import { resolveShareAssetUrl } from "@/lib/share-assets";
import { shareMetaFromResolve } from "@/lib/share-format";
import { setShareLaunchCookie } from "@/lib/share-launch";
import { duration, easeOut, transition } from "@/lib/publishing-motion";
import { downloadDataUrl, buildShareQrDataUrl } from "@/lib/share-qr";
import { resolveShareUrl } from "@/lib/share-url";
import type { Deployment } from "@/types/deployment";
import type { Project } from "@/types/project";

interface SharePageViewProps {
  project: Project;
  deployment: Deployment | null;
  targetUrl: string | null;
  published: boolean;
}

/**
 * Public Share Page — Google Docs for software.
 * Reads Project/Share metadata only. Launch sets a cookie then loads the app proxy.
 *
 * Extension points (future):
 * - Analytics: fire on mount / Open
 * - Password: gate before rendering actions
 * - Private projects: auth check before resolve
 * - Custom domains: same component, different host
 */
export function SharePageView({
  project: initialProject,
  deployment: initialDeployment,
  targetUrl: initialTargetUrl,
  published: initialPublished,
}: SharePageViewProps) {
  const [project, setProject] = useState(initialProject);
  const [deployment, setDeployment] = useState(initialDeployment);
  const [targetUrl, setTargetUrl] = useState(initialTargetUrl);
  const [published, setPublished] = useState(initialPublished);
  const [copied, setCopied] = useState(false);
  const [launching, setLaunching] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [qrBusy, setQrBusy] = useState(false);

  const shareUrl =
    resolveShareUrl(project.shareSlug, project.publicUrl ?? project.shareUrl) ??
    "";

  const meta = useMemo(
    () =>
      shareMetaFromResolve({
        project,
        deployment,
        published,
        targetUrl,
      }),
    [project, deployment, published, targetUrl],
  );

  const iconUrl = resolveShareAssetUrl(project.shareSlug, project.icon);
  const coverUrl = resolveShareAssetUrl(project.shareSlug, project.cover);
  const initial = meta.name.charAt(0).toUpperCase() || "P";
  const isLive = meta.availability === "live" && Boolean(targetUrl);
  const isOffline = meta.availability === "offline";

  useEffect(() => {
    if (!copied) return;
    const id = window.setTimeout(() => setCopied(false), 1800);
    return () => window.clearTimeout(id);
  }, [copied]);

  const copyLink = async () => {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
    } catch {
      setCopied(true);
    }
  };

  const openApplication = () => {
    if (!isLive || launching) return;
    // Future: analytics.track("share.open", { slug: project.shareSlug })
    setLaunching(true);
    setShareLaunchCookie(project.shareSlug);
    window.setTimeout(() => {
      // HTML rewrite virtualizes the SPA under /p/<slug>/ (React + Vue).
      window.location.assign(
        `/p/${encodeURIComponent(project.shareSlug)}`,
      );
    }, 280);
  };

  const retryAvailability = async () => {
    setRetrying(true);
    try {
      const resolved = await resolveShare(project.shareSlug);
      setProject(resolved.project);
      setDeployment(resolved.deployment);
      setTargetUrl(resolved.targetUrl);
      setPublished(resolved.published);
    } catch {
      // Keep last known metadata; Retry is best-effort.
    } finally {
      setRetrying(false);
    }
  };

  const downloadQr = async () => {
    if (!shareUrl || qrBusy) return;
    setQrBusy(true);
    try {
      const dataUrl = await buildShareQrDataUrl(shareUrl);
      downloadDataUrl(dataUrl, `${project.shareSlug}-publy-qr.png`);
    } finally {
      setQrBusy(false);
    }
  };

  return (
    <div className="relative min-h-screen overflow-hidden bg-[var(--bg)] text-[var(--text)]">
      <div className="pointer-events-none absolute inset-0 bg-glow" />
      <div className="pointer-events-none absolute inset-0 bg-grid opacity-50" />

      {coverUrl && (
        <div className="pointer-events-none absolute inset-x-0 top-0 h-72 overflow-hidden opacity-35">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={coverUrl} alt="" className="h-full w-full object-cover" />
          <div className="absolute inset-0 bg-gradient-to-b from-transparent via-[var(--bg)]/40 to-[var(--bg)]" />
        </div>
      )}

      <AnimatePresence>
        {launching && (
          <motion.div
            key="launch-veil"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: duration.slow, ease: easeOut }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--bg)]"
          >
            <motion.div
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={transition.base}
              className="text-center"
            >
              <p className="text-sm font-medium text-zinc-300">Opening…</p>
              <p className="mt-1 text-xs text-zinc-600">{meta.name}</p>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <motion.div
        animate={launching ? { opacity: 0, y: -6 } : { opacity: 1, y: 0 }}
        transition={{ duration: duration.slow, ease: easeOut }}
      >
        <header className="relative z-10 mx-auto flex max-w-3xl items-center justify-between px-6 py-6">
          <Link href="/" className="flex items-center gap-2.5">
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
            <span className="text-[15px] font-semibold tracking-tight text-zinc-100">
              Publy
            </span>
          </Link>
        </header>

        <main className="relative z-10 mx-auto flex min-h-[calc(100vh-88px)] max-w-3xl flex-col justify-center px-6 pb-16">
          <motion.div
            initial={false}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: duration.slow, ease: easeOut }}
            className="mx-auto w-full max-w-lg text-center"
          >
            <div className="mx-auto mb-8 flex h-[4.5rem] w-[4.5rem] items-center justify-center overflow-hidden rounded-2xl border border-white/[0.1] bg-white/[0.04] shadow-[0_0_40px_-12px_rgba(91,141,239,0.45)]">
              {iconUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={iconUrl}
                  alt=""
                  className="h-full w-full object-cover"
                />
              ) : (
                <span className="text-3xl font-semibold text-[#5b8def]">
                  {initial}
                </span>
              )}
            </div>

            <p className="text-[11px] font-medium uppercase tracking-[0.2em] text-zinc-600">
              Shared with you
            </p>

            <h1 className="mt-3 text-4xl font-semibold tracking-tight text-zinc-50 md:text-[2.75rem] md:leading-[1.1]">
              {meta.name}
            </h1>

            {meta.description && (
              <p className="mx-auto mt-4 max-w-md text-base leading-relaxed text-zinc-400">
                {meta.description}
              </p>
            )}

            <div className="mt-6 flex items-center justify-center gap-2">
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  isLive
                    ? "bg-[#3dd68c]"
                    : isOffline
                      ? "bg-amber-400"
                      : "bg-zinc-600"
                }`}
              />
              <span
                className={`text-sm ${
                  isLive
                    ? "text-[#3dd68c]"
                    : isOffline
                      ? "text-amber-200/90"
                      : "text-zinc-500"
                }`}
              >
                {meta.statusLabel}
              </span>
            </div>

            {shareUrl && (
              <p className="mx-auto mt-8 max-w-full break-all rounded-2xl border border-white/[0.08] bg-white/[0.02] px-4 py-3 font-mono text-sm text-[#7aa5f5]">
                {shareUrl}
              </p>
            )}

            <dl className="mx-auto mt-8 grid max-w-md grid-cols-2 gap-x-5 gap-y-5 text-left sm:grid-cols-4">
              <MetaCell label="Framework" value={meta.framework} />
              <MetaCell label="Deployment" value={meta.deploymentNumber} />
              <MetaCell label="Build duration" value={meta.buildDuration} />
              <MetaCell label="Published" value={meta.publishedTime} />
            </dl>

            <div className="mt-10">
              {isLive ? (
                <div className="flex flex-col items-stretch gap-3 sm:flex-row sm:justify-center">
                  <Button
                    size="lg"
                    className="min-w-[160px]"
                    onClick={openApplication}
                    disabled={launching}
                  >
                    <ExternalLink className="h-4 w-4" />
                    Open Application
                  </Button>
                  <Button
                    variant="secondary"
                    size="lg"
                    className="min-w-[140px]"
                    onClick={copyLink}
                  >
                    {copied ? (
                      <>
                        <Check className="h-4 w-4 text-[#3dd68c]" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-4 w-4" />
                        Copy Link
                      </>
                    )}
                  </Button>
                  <Button
                    variant="secondary"
                    size="lg"
                    className="min-w-[140px]"
                    onClick={downloadQr}
                    disabled={qrBusy}
                  >
                    <QrCode className="h-4 w-4" />
                    {qrBusy ? "Preparing…" : "Download QR"}
                  </Button>
                </div>
              ) : isOffline ? (
                <div className="mx-auto max-w-sm rounded-2xl border border-amber-400/20 bg-amber-400/[0.06] px-6 py-6">
                  <p className="text-base font-medium text-amber-50">
                    Application unavailable
                  </p>
                  <p className="mt-2 text-sm leading-relaxed text-amber-100/70">
                    This share link is valid, but the app isn’t online right
                    now.
                  </p>
                  <div className="mt-5 flex flex-col items-center gap-3 sm:flex-row sm:justify-center">
                    <Button
                      size="md"
                      onClick={retryAvailability}
                      disabled={retrying}
                    >
                      <RefreshCw
                        className={`h-4 w-4 ${retrying ? "animate-spin" : ""}`}
                      />
                      Retry
                    </Button>
                    <Button variant="secondary" size="md" onClick={copyLink}>
                      {copied ? (
                        <>
                          <Check className="h-4 w-4 text-[#3dd68c]" />
                          Copied
                        </>
                      ) : (
                        <>
                          <Copy className="h-4 w-4" />
                          Copy Link
                        </>
                      )}
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="mx-auto max-w-sm rounded-2xl border border-white/[0.08] bg-white/[0.02] px-6 py-6 text-sm text-zinc-400">
                  This project hasn’t been published yet.
                </div>
              )}
            </div>

            <p className="mt-14 text-xs tracking-wide text-zinc-600">
              Shared with{" "}
              <Link href="/" className="text-zinc-500 hover:text-zinc-300">
                Publy
              </Link>
            </p>
          </motion.div>
        </main>
      </motion.div>
    </div>
  );
}

function MetaCell({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-[10px] font-medium uppercase tracking-[0.14em] text-zinc-600">
        {label}
      </dt>
      <dd className="mt-1 truncate text-sm text-zinc-300">{value}</dd>
    </div>
  );
}
