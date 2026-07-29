"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { motion } from "framer-motion";
import {
  resolveCommand,
  type LineTone,
  type OutputLine,
} from "@/lib/cli-commands";
import {
  BlinkingCursor,
  ProgressBar,
  SpinnerLine,
} from "./TerminalEffects";

type HistoryEntry =
  | { id: string; type: "command"; text: string }
  | { id: string; type: "output"; line: OutputLine; settled?: boolean };

interface TerminalProps {
  autoCommand?: string;
  onOpenApp?: (path: string) => void;
  className?: string;
  compact?: boolean;
}

const TONE_CLASS: Record<LineTone, string> = {
  default: "text-[#e4e4e7]",
  muted: "text-[#a1a1aa]",
  success: "text-[#3dd68c]",
  info: "text-[#e4e4e7]",
  accent: "text-[#5b8def]",
  warn: "text-[#fbbf24]",
  dim: "text-[#71717a]",
};

let idCounter = 0;
function uid() {
  idCounter += 1;
  return `t-${idCounter}`;
}

function sleep(ms: number, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException("Aborted", "AbortError"));
      return;
    }
    const id = setTimeout(resolve, ms);
    signal?.addEventListener(
      "abort",
      () => {
        clearTimeout(id);
        reject(new DOMException("Aborted", "AbortError"));
      },
      { once: true }
    );
  });
}

function Prompt() {
  return (
    <span className="select-none shrink-0">
      <span className="text-[#5b8def]">➜</span>
      <span className="ml-2 text-[#3dd68c]">runlet</span>
      <span className="ml-2 text-[#71717a]">$</span>
    </span>
  );
}

export function Terminal({
  autoCommand = "publy publish ./runlet",
  onOpenApp,
  className = "",
  compact = false,
}: TerminalProps) {
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [awaitEnter, setAwaitEnter] = useState<string | null>(null);
  const [displayInput, setDisplayInput] = useState("");
  const [isAutoTyping, setIsAutoTyping] = useState(false);
  const [focused, setFocused] = useState(false);

  const inputRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const openPathRef = useRef<string | null>(null);
  const busyRef = useRef(false);
  const awaitEnterRef = useRef<string | null>(null);
  const playAbortRef = useRef<AbortController | null>(null);

  // Keep refs in sync for event handlers
  useEffect(() => {
    busyRef.current = busy;
  }, [busy]);
  useEffect(() => {
    awaitEnterRef.current = awaitEnter;
  }, [awaitEnter]);

  const focusInput = useCallback(() => {
    // Defer so it wins over any blur from re-renders
    requestAnimationFrame(() => {
      inputRef.current?.focus();
    });
  }, []);

  const scrollToBottom = useCallback(() => {
    requestAnimationFrame(() => {
      if (scrollRef.current) {
        scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
      }
    });
  }, []);

  useEffect(() => {
    scrollToBottom();
  }, [history, displayInput, input, busy, awaitEnter, scrollToBottom]);

  const playLines = useCallback(async (lines: OutputLine[], openPath?: string) => {
    playAbortRef.current?.abort();
    const controller = new AbortController();
    playAbortRef.current = controller;
    const { signal } = controller;

    setBusy(true);
    busyRef.current = true;
    openPathRef.current = openPath ?? null;

    try {
      for (const line of lines) {
        if (signal.aborted) break;
        await sleep(line.delay ?? 120, signal);

        if (line.kind === "await-enter") {
          const id = uid();
          setHistory((h) => [...h, { id, type: "output", line, settled: true }]);
          setAwaitEnter(openPathRef.current || "/demo/invoice");
          awaitEnterRef.current = openPathRef.current || "/demo/invoice";
          break;
        }

        if (line.kind === "spinner" || line.kind === "progress") {
          const id = uid();
          setHistory((h) => [
            ...h,
            { id, type: "output", line, settled: false },
          ]);

          const duration =
            line.kind === "spinner"
              ? (line.duration ?? 800)
              : (line.duration ?? 1200);

          await sleep(duration + 40, signal);
          setHistory((h) =>
            h.map((entry) =>
              entry.id === id && entry.type === "output"
                ? { ...entry, settled: true }
                : entry
            )
          );
          continue;
        }

        const id = uid();
        setHistory((h) => [...h, { id, type: "output", line, settled: true }]);
      }
    } catch {
      // aborted
    } finally {
      setBusy(false);
      busyRef.current = false;
      focusInput();
    }
  }, [focusInput]);

  const runCommand = useCallback(
    async (raw: string) => {
      const text = raw.trim();
      if (!text) return;

      setHistory((h) => [...h, { id: uid(), type: "command", text }]);
      setInput("");
      setDisplayInput("");

      const result = resolveCommand(text);
      if (result === "clear") {
        setHistory([]);
        focusInput();
        return;
      }
      if (!result) return;

      await playLines(result.lines, result.openOnEnter);
    },
    [playLines, focusInput]
  );

  // Auto-demo — abort-safe for React Strict Mode
  useEffect(() => {
    if (!autoCommand) return;

    const controller = new AbortController();
    const { signal } = controller;

    const run = async () => {
      try {
        setIsAutoTyping(true);
        await sleep(600, signal);

        let built = "";
        for (let i = 0; i < autoCommand.length; i++) {
          if (signal.aborted) return;
          built = autoCommand.slice(0, i + 1);
          setDisplayInput(built);
          await sleep(30 + Math.random() * 40, signal);
        }

        await sleep(400, signal);
        if (signal.aborted) return;

        setIsAutoTyping(false);
        setDisplayInput("");
        await runCommand(autoCommand);
      } catch {
        // aborted (Strict Mode remount) — reset so user can type
        setIsAutoTyping(false);
        setDisplayInput("");
      }
    };

    void run();

    return () => {
      controller.abort();
      playAbortRef.current?.abort();
    };
    // Only run once per autoCommand value on mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoCommand]);

  // Focus on mount
  useEffect(() => {
    focusInput();
  }, [focusInput]);

  const handleEnterOpen = useCallback(() => {
    const path = awaitEnterRef.current;
    if (!path) return;
    setAwaitEnter(null);
    awaitEnterRef.current = null;
    onOpenApp?.(path);
  }, [onOpenApp]);

  const dismissAwait = useCallback(() => {
    setAwaitEnter(null);
    awaitEnterRef.current = null;
    setHistory((h) => [
      ...h,
      {
        id: uid(),
        type: "output",
        line: {
          kind: "text",
          text: "(skipped — type another command)",
          tone: "dim",
        },
        settled: true,
      },
    ]);
    focusInput();
  }, [focusInput]);

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    // Waiting for Enter to open app
    if (awaitEnterRef.current) {
      if (e.key === "Enter") {
        e.preventDefault();
        handleEnterOpen();
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        dismissAwait();
        return;
      }
      // Block other keys while waiting
      e.preventDefault();
      return;
    }

    if (busyRef.current || isAutoTyping) {
      // Allow Escape to skip auto / cancel busy feel
      if (e.key === "Escape" && isAutoTyping) {
        e.preventDefault();
        return;
      }
      e.preventDefault();
      return;
    }

    if (e.key === "Enter") {
      e.preventDefault();
      void runCommand(input);
      return;
    }

    if (e.key === "l" && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      setHistory([]);
    }
  };

  // Global Enter while awaiting open
  useEffect(() => {
    if (!awaitEnter) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Enter") {
        e.preventDefault();
        handleEnterOpen();
      }
      if (e.key === "Escape") {
        e.preventDefault();
        dismissAwait();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [awaitEnter, handleEnterOpen, dismissAwait]);

  const promptValue = isAutoTyping ? displayInput : input;
  const canType = !busy && !isAutoTyping && !awaitEnter;

  return (
    <div
      className={`relative flex flex-col overflow-hidden rounded-2xl border border-white/[0.1] bg-[#0a0a0c] shadow-[0_0_0_1px_rgba(255,255,255,0.04),0_40px_80px_-20px_rgba(0,0,0,0.85)] ${className}`}
      onMouseDown={(e) => {
        // Don't block the real <input> from taking focus
        if ((e.target as HTMLElement).tagName === "INPUT") {
          setFocused(true);
          return;
        }
        e.preventDefault();
        focusInput();
        setFocused(true);
      }}
    >
      {/* Title bar */}
      <div className="flex items-center gap-3 border-b border-white/[0.06] bg-[#0e0e10] px-4 py-3">
        <div className="flex gap-2">
          <div className="h-3 w-3 rounded-full bg-[#ff5f57]" />
          <div className="h-3 w-3 rounded-full bg-[#febc2e]" />
          <div className="h-3 w-3 rounded-full bg-[#28c840]" />
        </div>
        <div className="flex flex-1 justify-center">
          <div className="rounded-md bg-white/[0.04] px-3 py-1 font-mono text-[11px] text-zinc-500">
            publy — zsh — ~/runlet
          </div>
        </div>
        <div className="w-14" />
      </div>

      {/* Body */}
      <div
        ref={scrollRef}
        className={`relative overflow-y-auto px-4 py-4 font-mono text-[13px] leading-6 ${
          compact ? "h-[340px]" : "h-[min(62vh,520px)]"
        }`}
      >
        <div className="mb-3 text-[#52525b]">
          Welcome to Publy CLI{" "}
          <span className="text-[#3f3f46]">v0.9.2</span>
          <br />
          Type <span className="text-[#a1a1aa]">help</span> for commands.
        </div>

        {history.map((entry) => (
          <div key={entry.id} className="min-h-[1.5rem]">
            {entry.type === "command" && (
              <div className="flex flex-wrap gap-x-2">
                <Prompt />
                <span className="text-[#f4f4f5]">{entry.text}</span>
              </div>
            )}
            {entry.type === "output" && (
              <OutputLineView line={entry.line} settled={!!entry.settled} />
            )}
          </div>
        ))}

        {/* Active prompt line — always visible when not mid-output */}
        {(canType || isAutoTyping) && (
          <div className="flex items-center gap-x-2">
            <Prompt />
            <span className="inline-flex min-w-[1ch] items-center whitespace-pre text-[#f4f4f5]">
              {promptValue}
              {(focused || isAutoTyping) && <BlinkingCursor />}
            </span>
          </div>
        )}

        {awaitEnter && (
          <div className="relative z-20 mt-1 flex flex-wrap items-center gap-3 text-[#71717a]">
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
                handleEnterOpen();
              }}
              className="underline-offset-2 hover:text-[#a1a1aa] hover:underline"
            >
              ↵ Press Enter to open
            </button>
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
                dismissAwait();
              }}
              className="text-[#52525b] hover:text-[#a1a1aa]"
            >
              Esc to stay in terminal
            </button>
          </div>
        )}

        {/* Real input — always mounted so typing works */}
        <input
          ref={inputRef}
          value={input}
          onChange={(e) => {
            if (!canType) return;
            setInput(e.target.value);
          }}
          onKeyDown={onKeyDown}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          spellCheck={false}
          autoComplete="off"
          autoCapitalize="off"
          autoCorrect="off"
          aria-label="Terminal input"
          className="absolute left-0 right-0 top-0 z-10 h-full w-full cursor-text caret-transparent opacity-0"
        />
      </div>
    </div>
  );
}

function OutputLineView({
  line,
  settled,
}: {
  line: OutputLine;
  settled: boolean;
}) {
  if (line.kind === "blank") {
    return <div className="h-3" />;
  }

  if (line.kind === "text") {
    return (
      <motion.div
        initial={{ opacity: 0, x: -4 }}
        animate={{ opacity: 1, x: 0 }}
        transition={{ duration: 0.18 }}
        className={TONE_CLASS[line.tone ?? "default"]}
      >
        {colorizeText(line.text)}
      </motion.div>
    );
  }

  if (line.kind === "link") {
    return (
      <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
        <a
          href={line.url}
          className="text-[#5b8def] underline decoration-[#5b8def]/30 underline-offset-4 transition-colors hover:text-[#7ba5f5]"
          onClick={(e) => e.preventDefault()}
          onMouseDown={(e) => e.stopPropagation()}
        >
          {line.label || line.url}
        </a>
      </motion.div>
    );
  }

  if (line.kind === "progress") {
    if (settled) {
      return (
        <div className="font-mono text-[13px] leading-6">
          <span className="text-[#5b8def]">{"█".repeat(20)}</span>
          <span className="ml-3 tabular-nums text-[#a1a1aa]">100%</span>
        </div>
      );
    }
    return (
      <ProgressBar duration={line.duration ?? 1200} onDone={() => {}} />
    );
  }

  if (line.kind === "spinner") {
    if (settled) {
      return (
        <div className="font-mono text-[13px] leading-6 text-[#a1a1aa]">
          <span className="text-[#3dd68c]">✓</span>
          <span className="ml-2">{line.text.replace(/\.\.\.$/, "")}</span>
        </div>
      );
    }
    return (
      <SpinnerLine
        text={line.text}
        duration={line.duration ?? 800}
        onDone={() => {}}
      />
    );
  }

  if (line.kind === "await-enter") {
    return (
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        className="text-[#a1a1aa]"
      >
        {line.hint || "Press ENTER to open."}
        <BlinkingCursor />
      </motion.div>
    );
  }

  return null;
}

function colorizeText(text: string): ReactNode {
  return text;
}
