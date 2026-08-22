"use client";

import { useEffect, useState } from "react";
import { Check, Copy, ExternalLink, Link2 } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { resolveShareUrl } from "@/lib/share-url";

interface ShareLinkPanelProps {
  shareSlug: string;
  shareUrl?: string | null;
  compact?: boolean;
}

/** Permanent project share link — never surfaces localhost as the primary URL. */
export function ShareLinkPanel({
  shareSlug,
  shareUrl,
  compact = false,
}: ShareLinkPanelProps) {
  const [copied, setCopied] = useState(false);
  const url = resolveShareUrl(shareSlug, shareUrl); // shareUrl === publicUrl

  useEffect(() => {
    if (!copied) return;
    const id = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(id);
  }, [copied]);

  if (!url) return null;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      setCopied(true);
    }
  };

  if (compact) {
    return (
      <div className="flex items-center gap-2">
        <Link2 className="h-3.5 w-3.5 shrink-0 text-zinc-600" />
        <span className="truncate font-mono text-xs text-[#5b8def]">{url}</span>
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-white/[0.08] bg-white/[0.02] p-4">
      <p className="text-xs font-medium uppercase tracking-wider text-zinc-600">
        Permanent Share Link
      </p>
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        className="mt-2 block break-all font-mono text-sm text-[#5b8def] transition-colors hover:text-[#7aa5f5]"
      >
        {url}
      </a>
      <p className="mt-2 text-xs text-zinc-600">
        Anyone with this link can use your application.
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" onClick={copy}>
          {copied ? (
            <>
              <Check className="h-3.5 w-3.5 text-[#3dd68c]" />
              Copied
            </>
          ) : (
            <>
              <Copy className="h-3.5 w-3.5" />
              Copy Share Link
            </>
          )}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => window.open(url, "_blank", "noopener,noreferrer")}
        >
          <ExternalLink className="h-3.5 w-3.5" />
          Launch App
        </Button>
      </div>
    </div>
  );
}
