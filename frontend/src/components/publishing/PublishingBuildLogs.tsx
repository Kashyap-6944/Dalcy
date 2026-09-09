"use client";

import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Check, ChevronDown, Terminal } from "lucide-react";
import type {
  DeploymentLog,
  DeploymentLogLevel,
} from "@/types/deployment-log";
import { duration, easeOut, transition } from "@/lib/publishing-motion";

interface PublishingBuildLogsProps {
  logs: DeploymentLog[];
  /** Stop auto-refresh UI updates and show completion banner. */
  frozen?: boolean;
  complete?: boolean;
  summary?: string | null;
}

const levelColor: Record<DeploymentLogLevel, string> = {
  INFO: "text-zinc-400",
  SUCCESS: "text-[#3dd68c]",
  WARNING: "text-amber-300",
  ERROR: "text-red-300",
};

const levelLabel: Record<DeploymentLogLevel, string> = {
  INFO: "INF",
  SUCCESS: "OK ",
  WARNING: "WRN",
  ERROR: "ERR",
};

function formatTime(timestamp: string) {
  return new Intl.DateTimeFormat(undefined, {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).format(new Date(timestamp));
}

/**
 * Collapsible live build terminal for the Publishing Experience.
 * Reads the existing Logs API via parent polling — no SSE.
 */
export function PublishingBuildLogs({
  logs,
  frozen = false,
  complete = false,
  summary = null,
}: PublishingBuildLogsProps) {
  const [expanded, setExpanded] = useState(false);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const stickToBottom = useRef(true);
  const seenIds = useRef(new Set<string>());
  const [freshIds, setFreshIds] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    const next = new Set<string>();
    for (const log of logs) {
      if (!seenIds.current.has(log.id)) {
        next.add(log.id);
        seenIds.current.add(log.id);
      }
    }
    if (next.size > 0) {
      setFreshIds(next);
      const timer = window.setTimeout(() => setFreshIds(new Set()), 320);
      return () => window.clearTimeout(timer);
    }
  }, [logs]);

  useEffect(() => {
    if (!expanded || frozen || !stickToBottom.current) return;
    const node = scrollerRef.current;
    if (node) {
      node.scrollTop = node.scrollHeight;
    }
  }, [logs.length, expanded, frozen]);

  const onScroll = () => {
    const node = scrollerRef.current;
    if (!node) return;
    const distance = node.scrollHeight - node.scrollTop - node.clientHeight;
    stickToBottom.current = distance < 48;
  };

  return (
    <div className="mt-5 overflow-hidden rounded-2xl border border-white/[0.08] bg-[#050506]/90">
      <motion.button
        type="button"
        onClick={() => setExpanded((value) => !value)}
        whileHover={{ backgroundColor: "rgba(255,255,255,0.03)" }}
        whileTap={{ scale: 0.995 }}
        transition={transition.fast}
        className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left"
        aria-expanded={expanded}
      >
        <div className="flex items-center gap-2.5">
          <Terminal className="h-3.5 w-3.5 text-zinc-500" />
          <span className="text-xs font-medium text-zinc-300">
            View detailed logs
          </span>
          <motion.span
            key={logs.length}
            initial={{ opacity: 0.4 }}
            animate={{ opacity: 1 }}
            transition={transition.fast}
            className="font-mono text-[10px] text-zinc-600"
          >
            {logs.length} lines
          </motion.span>
          {!frozen && logs.length > 0 && (
            <motion.span
              className="h-1.5 w-1.5 rounded-full bg-[#5b8def]"
              animate={{ opacity: [0.45, 1, 0.45] }}
              transition={{
                duration: 1.5,
                repeat: Infinity,
                ease: "easeInOut",
              }}
            />
          )}
        </div>
        <motion.span
          animate={{ rotate: expanded ? 180 : 0 }}
          transition={transition.base}
        >
          <ChevronDown className="h-4 w-4 text-zinc-500" />
        </motion.span>
      </motion.button>

      <AnimatePresence initial={false}>
        {!expanded && summary && (
          <motion.p
            key={summary}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="border-t border-white/[0.06] px-4 py-2.5 font-mono text-[11px] text-zinc-500"
          >
            {summary}
          </motion.p>
        )}
        {expanded && (
          <motion.div
            key="terminal"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: duration.slow, ease: easeOut }}
            className="overflow-hidden border-t border-white/[0.06]"
          >
            <div
              ref={scrollerRef}
              onScroll={onScroll}
              className="h-[220px] overflow-y-auto px-3 py-3 font-mono text-[11px] leading-5"
            >
              {logs.length === 0 ? (
                <motion.p
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  transition={transition.base}
                  className="px-1 text-zinc-600"
                >
                  Waiting for build output…
                </motion.p>
              ) : (
                <ul aria-label="Build logs" className="space-y-0.5">
                  {logs.map((log) => {
                    const isFresh = freshIds.has(log.id);
                    return (
                      <motion.li
                        key={log.id}
                        initial={
                          isFresh ? { opacity: 0, y: 3 } : false
                        }
                        animate={{ opacity: 1, y: 0 }}
                        transition={transition.fast}
                        className="grid grid-cols-[58px_28px_minmax(0,1fr)] gap-2"
                      >
                        <time
                          dateTime={log.timestamp}
                          className="shrink-0 text-zinc-700"
                        >
                          {formatTime(log.timestamp)}
                        </time>
                        <span
                          className={`shrink-0 font-semibold ${levelColor[log.level]}`}
                        >
                          {levelLabel[log.level]}
                        </span>
                        <span
                          className={`whitespace-pre-wrap break-words ${levelColor[log.level]}`}
                        >
                          {log.message}
                        </span>
                      </motion.li>
                    );
                  })}
                </ul>
              )}
            </div>

            <AnimatePresence>
              {complete && (
                <motion.div
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  transition={transition.base}
                  className="flex items-center gap-2 border-t border-[#3dd68c]/20 bg-[#3dd68c]/10 px-4 py-2.5 text-xs font-medium text-[#3dd68c]"
                >
                  <motion.span
                    initial={{ opacity: 0, scale: 0.9 }}
                    animate={{ opacity: 1, scale: 1 }}
                    transition={transition.fast}
                  >
                    <Check className="h-3.5 w-3.5" strokeWidth={2.75} />
                  </motion.span>
                  Build Complete
                </motion.div>
              )}
            </AnimatePresence>

            {frozen && !complete && (
              <div className="border-t border-white/[0.06] px-4 py-2 text-[10px] text-zinc-600">
                Log stream paused
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
