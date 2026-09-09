"use client";

import { useEffect, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Check,
  Copy,
  ExternalLink,
  LayoutDashboard,
  RotateCcw,
  Share2,
} from "lucide-react";
import { ActivityTimeline } from "@/components/dashboard/ActivityTimeline";
import { DeploymentLogs } from "@/components/dashboard/DeploymentLogs";
import { ExpandableSection } from "@/components/magic-upload/ExpandableSection";
import { Button } from "@/components/ui/Button";
import { useProject } from "@/hooks/useProjects";
import { duration, easeOut, transition } from "@/lib/publishing-motion";
import { resolveShareUrl } from "@/lib/share-url";
import type { Deployment, DeploymentRuntimeConfig } from "@/types/deployment";

interface DeploymentSuccessProps {
  deployment: Deployment;
  runtime?: DeploymentRuntimeConfig | null;
  onUploadAnother: () => void;
}

function displayValue(value: string | number | null | undefined) {
  return value === null || value === undefined || value === ""
    ? "—"
    : String(value);
}

function formatDuration(startedAt: string | null, completedAt: string | null) {
  if (!startedAt || !completedAt) return null;
  const ms = new Date(completedAt).getTime() - new Date(startedAt).getTime();
  if (!Number.isFinite(ms) || ms < 0) return null;
  if (ms < 1_000) return "<1s";
  const totalSec = Math.round(ms / 1_000);
  if (totalSec < 60) return `${totalSec}s`;
  const minutes = Math.floor(totalSec / 60);
  const seconds = totalSec % 60;
  return seconds === 0 ? `${minutes}m` : `${minutes}m ${seconds}s`;
}

function formatPublishedTime(value: string | null | undefined) {
  if (!value) return null;
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(value));
}

const stagger = {
  hidden: { opacity: 0 },
  show: {
    opacity: 1,
    transition: { staggerChildren: 0.04, delayChildren: 0.04 },
  },
};

const item = {
  hidden: { opacity: 0, y: 6 },
  show: {
    opacity: 1,
    y: 0,
    transition: { duration: duration.base, ease: easeOut },
  },
};

/**
 * Publish Success — emotional focus is Share, not Deploy.
 * Canonical /p/<slug> URL only; never surfaces Docker host ports.
 */
export function DeploymentSuccess({
  deployment,
  runtime = null,
  onUploadAnother,
}: DeploymentSuccessProps) {
  const [copied, setCopied] = useState(false);
  const [shared, setShared] = useState(false);
  const [opened, setOpened] = useState(false);
  const projectQuery = useProject(deployment.projectId ?? null);
  const project = projectQuery.data;

  const shareUrl = resolveShareUrl(
    project?.shareSlug,
    project?.publicUrl ?? project?.shareUrl,
  );

  const appName =
    project?.displayTitle ||
    project?.title ||
    deployment.applicationName ||
    "Your app";
  const buildDuration = formatDuration(
    deployment.startedAt,
    deployment.completedAt,
  );
  const publishedTime = formatPublishedTime(
    deployment.completedAt ?? deployment.updatedAt,
  );

  useEffect(() => {
    if (!copied) return;
    const id = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(id);
  }, [copied]);

  useEffect(() => {
    if (!shared) return;
    const id = setTimeout(() => setShared(false), 2000);
    return () => clearTimeout(id);
  }, [shared]);

  useEffect(() => {
    if (!opened) return;
    const id = setTimeout(() => setOpened(false), 900);
    return () => clearTimeout(id);
  }, [opened]);

  const copyUrl = async () => {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
    } catch {
      setCopied(true);
    }
  };

  const openApp = () => {
    if (!shareUrl) return;
    setOpened(true);
    window.open(shareUrl, "_blank", "noopener,noreferrer");
  };

  const shareNative = async () => {
    if (!shareUrl) return;
    if (typeof navigator !== "undefined" && navigator.share) {
      try {
        await navigator.share({
          title: appName,
          text: `Open ${appName} on Publy`,
          url: shareUrl,
        });
        setShared(true);
        return;
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") {
          return;
        }
      }
    }
    await copyUrl();
    setShared(true);
  };

  const metaItems = [
    { label: "Framework", value: deployment.framework },
    { label: "Runtime", value: deployment.runtime },
    {
      label: "Deployment",
      value: deployment.deploymentNumber
        ? `#${deployment.deploymentNumber}`
        : null,
    },
    { label: "Build", value: buildDuration },
    { label: "Published", value: publishedTime },
  ].filter((item) => item.value);

  return (
    <motion.div
      variants={stagger}
      initial="hidden"
      animate="show"
      className="mx-auto w-full max-w-2xl text-center"
    >
      <motion.div
        variants={item}
        className="mx-auto mb-7 flex h-14 w-14 items-center justify-center rounded-full bg-[#3dd68c]/12 ring-1 ring-[#3dd68c]/25"
      >
        <motion.div
          initial={{ opacity: 0, scale: 0.92 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: duration.base, ease: easeOut, delay: 0.06 }}
        >
          <Check
            className="h-7 w-7 text-[#3dd68c]"
            strokeWidth={2.5}
            aria-hidden
          />
        </motion.div>
      </motion.div>

      <motion.p
        variants={item}
        className="text-sm font-medium tracking-wide text-[#3dd68c]/90"
      >
        Live
      </motion.p>

      <motion.h1
        variants={item}
        className="mt-2 text-2xl font-semibold tracking-tight text-zinc-100 md:text-3xl"
      >
        Your app is live.
      </motion.h1>

      <motion.p
        variants={item}
        className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-zinc-500"
      >
        {appName} is live. Send the link — anyone can open it.
      </motion.p>

      {shareUrl ? (
        <motion.div variants={item} className="mt-10">
          <motion.a
            href={shareUrl}
            target="_blank"
            rel="noopener noreferrer"
            whileHover={{
              y: -1,
              borderColor: "rgba(91,141,239,0.35)",
            }}
            transition={transition.fast}
            className="group relative mx-auto block max-w-full rounded-3xl border border-white/[0.1] bg-gradient-to-b from-white/[0.05] to-white/[0.015] px-5 py-7 shadow-[0_0_80px_-36px_rgba(91,141,239,0.55)] md:px-8 md:py-9"
          >
          <span className="mb-3 block text-[11px] font-medium uppercase tracking-[0.18em] text-zinc-600">
            Live link
          </span>
            <span className="block break-all font-mono text-xl leading-snug tracking-tight text-[#7aa5f5] transition-colors duration-200 group-hover:text-[#9bbcff] md:text-2xl lg:text-[1.65rem]">
              {shareUrl}
            </span>
          </motion.a>
        </motion.div>
      ) : (
        <motion.p variants={item} className="mt-10 text-sm text-zinc-500">
          Preparing your share link…
        </motion.p>
      )}

      <motion.div
        variants={item}
        className="mt-7 flex flex-col items-stretch justify-center gap-3 sm:flex-row sm:items-center"
      >
        <Button
          size="lg"
          className="min-w-[120px]"
          disabled={!shareUrl}
          onClick={openApp}
        >
          <FeedbackLabel
            active={opened}
            idleIcon={<ExternalLink className="h-4 w-4" />}
            idleLabel="Open application"
            activeIcon={<Check className="h-4 w-4 text-[#3dd68c]" />}
            activeLabel="Opened"
          />
        </Button>
        <Button
          variant="secondary"
          size="lg"
          className="min-w-[120px]"
          disabled={!shareUrl}
          onClick={copyUrl}
        >
          <FeedbackLabel
            active={copied}
            idleIcon={<Copy className="h-4 w-4" />}
            idleLabel="Copy link"
            activeIcon={<Check className="h-4 w-4 text-[#3dd68c]" />}
            activeLabel="Copied"
          />
        </Button>
        <Button
          variant="secondary"
          size="lg"
          className="min-w-[120px]"
          disabled={!shareUrl}
          onClick={shareNative}
        >
          <FeedbackLabel
            active={shared}
            idleIcon={<Share2 className="h-4 w-4" />}
            idleLabel="Share"
            activeIcon={<Check className="h-4 w-4 text-[#3dd68c]" />}
            activeLabel="Shared"
          />
        </Button>
      </motion.div>

      {metaItems.length > 0 && (
        <motion.dl
          variants={item}
          className="mx-auto mt-12 grid max-w-xl grid-cols-2 gap-x-6 gap-y-5 border-t border-white/[0.06] pt-8 text-left sm:grid-cols-3 md:grid-cols-5"
        >
          {metaItems.map((meta) => (
            <div key={meta.label} className="min-w-0">
              <dt className="text-[10px] font-medium uppercase tracking-[0.14em] text-zinc-600">
                {meta.label}
              </dt>
              <dd className="mt-1 truncate text-sm text-zinc-300">
                {displayValue(meta.value)}
              </dd>
            </div>
          ))}
        </motion.dl>
      )}

      <motion.div
        variants={item}
        className="mt-6 flex flex-wrap items-center justify-center gap-2"
      >
        <Button href="/dashboard" variant="ghost" size="sm">
          <LayoutDashboard className="h-3.5 w-3.5" />
          Dashboard
        </Button>
        <Button href={`/deploy/${deployment.deploymentId}`} variant="ghost" size="sm">
          View deployment
        </Button>
        <Button variant="ghost" size="sm" onClick={onUploadAnother}>
          <RotateCcw className="h-3.5 w-3.5" />
          Publish another version
        </Button>
      </motion.div>

      <motion.div variants={item} className="mt-10 space-y-3 text-left">
        <ExpandableSection title="Activity">
          <ActivityTimeline deploymentId={deployment.deploymentId} />
        </ExpandableSection>
        <ExpandableSection title="Logs">
          <DeploymentLogs deploymentId={deployment.deploymentId} />
        </ExpandableSection>
        <ExpandableSection title="Runtime">
          {runtime ? (
            <dl className="grid gap-3 text-sm">
              {[
                ["Base Image", runtime.baseImage],
                ["Install", runtime.installCommand],
                ["Build", runtime.buildCommand],
                ["Start", runtime.startCommand],
                ["Health Check", runtime.healthCheck],
                ["Memory", runtime.memoryLimit],
                ["CPU", runtime.cpuLimit],
              ].map(([label, value]) => (
                <div
                  key={String(label)}
                  className="grid grid-cols-[110px_1fr] gap-3"
                >
                  <dt className="text-zinc-600">{label}</dt>
                  <dd className="break-all font-mono text-xs text-zinc-300">
                    {displayValue(value)}
                  </dd>
                </div>
              ))}
            </dl>
          ) : (
            <p className="text-sm text-zinc-600">Runtime details unavailable.</p>
          )}
        </ExpandableSection>
      </motion.div>
    </motion.div>
  );
}

/** Crossfade idle ↔ confirmation label in ~200ms. */
function FeedbackLabel({
  active,
  idleIcon,
  idleLabel,
  activeIcon,
  activeLabel,
}: {
  active: boolean;
  idleIcon: ReactNode;
  idleLabel: string;
  activeIcon: ReactNode;
  activeLabel: string;
}) {
  return (
    <span className="relative inline-flex h-5 min-w-[4.5rem] items-center justify-center">
      <AnimatePresence mode="wait" initial={false}>
        <motion.span
          key={active ? "active" : "idle"}
          initial={{ opacity: 0, y: 3 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -3 }}
          transition={transition.fast}
          className="inline-flex items-center justify-center gap-2"
        >
          {active ? activeIcon : idleIcon}
          {active ? activeLabel : idleLabel}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}
