export type LineTone =
  | "default"
  | "muted"
  | "success"
  | "info"
  | "accent"
  | "warn"
  | "dim";

export type OutputLine =
  | { kind: "text"; text: string; tone?: LineTone; delay?: number }
  | { kind: "blank"; delay?: number }
  | { kind: "progress"; duration?: number; delay?: number }
  | { kind: "link"; url: string; label?: string; delay?: number }
  | { kind: "spinner"; text: string; duration?: number; delay?: number }
  | { kind: "await-enter"; hint?: string; delay?: number };

export interface CommandResult {
  lines: OutputLine[];
  openOnEnter?: string;
}

const LIVE_URL = "https://runlet.publy.app";

function publishFlow(path?: string): CommandResult {
  const target = path || "./runlet";
  return {
    openOnEnter: "/demo/invoice",
    lines: [
      { kind: "blank", delay: 200 },
      { kind: "spinner", text: "Analyzing project...", duration: 900, delay: 100 },
      { kind: "blank", delay: 80 },
      { kind: "text", text: "✓  Next.js application detected", tone: "success", delay: 280 },
      { kind: "text", text: "✓  Node.js 20", tone: "success", delay: 220 },
      { kind: "text", text: "✓  package.json found", tone: "success", delay: 200 },
      { kind: "text", text: "✓  Dependencies resolved", tone: "success", delay: 260 },
      { kind: "blank", delay: 180 },
      {
        kind: "text",
        text: `📦  Packaging application (${target})...`,
        tone: "info",
        delay: 200,
      },
      { kind: "progress", duration: 1400, delay: 150 },
      { kind: "blank", delay: 120 },
      { kind: "spinner", text: "Provisioning runtime...", duration: 1000, delay: 100 },
      { kind: "text", text: "✓  Runtime Ready", tone: "success", delay: 250 },
      { kind: "blank", delay: 120 },
      { kind: "text", text: "🌍  Configuring secure endpoint...", tone: "info", delay: 200 },
      { kind: "text", text: "✓  HTTPS Enabled", tone: "success", delay: 280 },
      { kind: "text", text: "✓  DNS Ready", tone: "success", delay: 220 },
      { kind: "blank", delay: 120 },
      { kind: "spinner", text: "Issuing SSL Certificate...", duration: 900, delay: 100 },
      { kind: "text", text: "✓  Complete", tone: "success", delay: 220 },
      { kind: "blank", delay: 200 },
      {
        kind: "text",
        text: "🚀  Application Published Successfully",
        tone: "accent",
        delay: 280,
      },
      { kind: "blank", delay: 160 },
      { kind: "text", text: "Live URL:", tone: "muted", delay: 150 },
      { kind: "link", url: LIVE_URL, delay: 200 },
      { kind: "blank", delay: 240 },
      { kind: "await-enter", hint: "Press ENTER to open.", delay: 100 },
    ],
  };
}

function statusFlow(): CommandResult {
  return {
    lines: [
      { kind: "blank", delay: 150 },
      { kind: "text", text: `●  ${LIVE_URL.replace("https://", "")}`, tone: "accent", delay: 200 },
      { kind: "text", text: "   Status      live", tone: "success", delay: 160 },
      { kind: "text", text: "   Runtime     Node.js 20", tone: "muted", delay: 140 },
      { kind: "text", text: "   Region      us-east-1", tone: "muted", delay: 140 },
      { kind: "text", text: "   Uptime      99.98%", tone: "muted", delay: 140 },
      { kind: "text", text: "   Last deploy 2 minutes ago", tone: "muted", delay: 160 },
      { kind: "blank", delay: 100 },
      {
        kind: "text",
        text: "   Requests    1.2k  ·  p95 48ms",
        tone: "dim",
        delay: 160,
      },
    ],
  };
}

function logsFlow(): CommandResult {
  return {
    lines: [
      { kind: "blank", delay: 150 },
      {
        kind: "text",
        text: `Streaming logs for runlet…`,
        tone: "muted",
        delay: 200,
      },
      { kind: "blank", delay: 120 },
      {
        kind: "text",
        text: "10:14:02  GET  /api/invoices          200  12ms",
        tone: "dim",
        delay: 180,
      },
      {
        kind: "text",
        text: "10:14:05  GET  /api/customers         200   9ms",
        tone: "dim",
        delay: 160,
      },
      {
        kind: "text",
        text: "10:14:11  POST /api/invoices          201  34ms",
        tone: "dim",
        delay: 180,
      },
      {
        kind: "text",
        text: "10:14:18  GET  /dashboard             200   6ms",
        tone: "dim",
        delay: 160,
      },
      {
        kind: "text",
        text: "10:14:22  ✓   Health check passed",
        tone: "success",
        delay: 200,
      },
      { kind: "blank", delay: 100 },
      {
        kind: "text",
        text: "(demo) Press Ctrl+C to stop streaming",
        tone: "dim",
        delay: 150,
      },
    ],
  };
}

function openFlow(): CommandResult {
  return {
    openOnEnter: "/demo/invoice",
    lines: [
      { kind: "blank", delay: 120 },
      {
        kind: "text",
        text: `Opening ${LIVE_URL} …`,
        tone: "info",
        delay: 250,
      },
      { kind: "blank", delay: 180 },
      {
        kind: "await-enter",
        hint: "Press ENTER to continue.",
        delay: 100,
      },
    ],
  };
}

function helpFlow(): CommandResult {
  return {
    lines: [
      { kind: "blank", delay: 100 },
      {
        kind: "text",
        text: "Publy CLI — publish software, not infrastructure.",
        tone: "muted",
        delay: 150,
      },
      { kind: "blank", delay: 80 },
      {
        kind: "text",
        text: "  publy publish [path]   Publish an application",
        tone: "default",
        delay: 100,
      },
      {
        kind: "text",
        text: "  publy status           Show deployment status",
        tone: "default",
        delay: 80,
      },
      {
        kind: "text",
        text: "  publy logs             Stream application logs",
        tone: "default",
        delay: 80,
      },
      {
        kind: "text",
        text: "  publy open             Open live URL",
        tone: "default",
        delay: 80,
      },
      {
        kind: "text",
        text: "  clear                   Clear the terminal",
        tone: "default",
        delay: 80,
      },
      {
        kind: "text",
        text: "  help                    Show this help",
        tone: "default",
        delay: 80,
      },
    ],
  };
}

export function resolveCommand(input: string): CommandResult | "clear" | null {
  const trimmed = input.trim().replace(/\s+/g, " ");
  if (!trimmed) return null;

  const lower = trimmed.toLowerCase();

  if (lower === "clear" || lower === "cls") return "clear";

  if (
    lower === "help" ||
    lower === "publy" ||
    lower === "publy --help" ||
    lower === "publy -h"
  ) {
    return helpFlow();
  }

  if (lower === "publy publish" || lower.startsWith("publy publish ")) {
    const parts = trimmed.split(" ");
    const path = parts.length > 2 ? parts.slice(2).join(" ") : undefined;
    return publishFlow(path);
  }

  if (lower === "publy status") return statusFlow();
  if (lower === "publy logs") return logsFlow();
  if (lower === "publy open") return openFlow();

  // Friendly alias if someone still types the old demo name as a command prefix
  if (lower === "runlet publish" || lower.startsWith("runlet publish ")) {
    return publishFlow("./runlet");
  }

  if (lower.startsWith("publy ")) {
    return {
      lines: [
        { kind: "blank", delay: 80 },
        {
          kind: "text",
          text: `Unknown command: ${trimmed.slice(6)}`,
          tone: "warn",
          delay: 120,
        },
        {
          kind: "text",
          text: "Run `help` to see available commands.",
          tone: "dim",
          delay: 100,
        },
      ],
    };
  }

  return {
    lines: [
      { kind: "blank", delay: 80 },
      {
        kind: "text",
        text: `command not found: ${trimmed.split(" ")[0]}`,
        tone: "warn",
        delay: 120,
      },
      {
        kind: "text",
        text: "Try `publy publish` or `help`",
        tone: "dim",
        delay: 100,
      },
    ],
  };
}
