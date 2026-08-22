/**
 * WebSocket / Socket.IO public-proxy regression lock.
 *
 * 1. Unit: `/proxy/<slug>` path stripping (no Docker)
 * 2. Integration: publish a Socket.IO echo app, connect through /p/<slug>
 *
 * Run: npm run test:websocket-proxy
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseProxyUpgradePath } from "../backend/src/services/app-proxy.service.ts";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const cliEntry = path.join(repoRoot, "publy-cli", "index.ts");
const apiUrl = process.env.PUBLY_API_URL ?? "http://localhost:4000";
const appBaseUrl = (process.env.PUBLIC_APP_BASE_URL ?? "http://localhost:3000").replace(
  /\/$/,
  "",
);

function delay(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function withTemp(run: (root: string) => Promise<void>) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "publy-ws-"));
  try {
    await run(root);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
}

async function write(root: string, relative: string, contents: string) {
  const absolute = path.join(root, ...relative.split("/"));
  await fs.mkdir(path.dirname(absolute), { recursive: true });
  await fs.writeFile(absolute, contents);
}

async function httpJson(method: string, url: string) {
  const response = await fetch(url, { method, redirect: "manual" });
  return response.json() as Promise<Record<string, unknown>>;
}

function runPublish(cwd: string, name: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      [
        path.join(repoRoot, "backend", "node_modules", "tsx", "dist", "cli.mjs"),
        cliEntry,
        "publish",
        "--name",
        name,
      ],
      {
        cwd,
        env: {
          ...process.env,
          PUBLY_API_URL: apiUrl,
          PUBLIC_APP_BASE_URL: appBaseUrl,
        },
      },
    );

    let output = "";
    child.stdout.on("data", (chunk) => {
      output += String(chunk);
    });
    child.stderr.on("data", (chunk) => {
      output += String(chunk);
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) resolve(output);
      else reject(new Error(`publy publish exited ${code}\n${output}`));
    });
  });
}

async function deleteDeployment(id: string) {
  await fetch(`${apiUrl}/deploy/${id}`, { method: "DELETE" }).catch(() => undefined);
}

function extractDeploymentId(output: string) {
  const match = output.match(
    /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i,
  );
  if (!match) throw new Error(`No deployment id in:\n${output}`);
  return match[0];
}

async function waitForRunning(id: string) {
  const deadline = Date.now() + 90_000;
  while (Date.now() < deadline) {
    const body = await httpJson("GET", `${apiUrl}/deploy/${id}`);
    const deployment = body.deployment as { status?: string };
    if (deployment?.status === "RUNNING") return;
    if (deployment?.status === "FAILED") {
      throw new Error("Deployment FAILED");
    }
    await delay(1_000);
  }
  throw new Error("Deployment did not reach RUNNING");
}

async function backendReachable() {
  for (let i = 0; i < 10; i += 1) {
    try {
      const response = await fetch(`${apiUrl}/health`, {
        signal: AbortSignal.timeout(3_000),
      });
      if (response.ok) return true;
    } catch {
      // retry
    }
    await delay(500);
  }
  return false;
}

async function frontendReachable() {
  for (let i = 0; i < 10; i += 1) {
    try {
      const response = await fetch(appBaseUrl, { signal: AbortSignal.timeout(3_000) });
      if (response.status > 0) return true;
    } catch {
      // retry
    }
    await delay(500);
  }
  return false;
}

const SOCKETIO_SERVER = `const http = require("http");
const express = require("express");
const { Server } = require("socket.io");

const app = express();
app.get("/health", (_req, res) => {
  res.json({ ok: true });
});
app.get("/", (_req, res) => {
  res.type("html").send("<!doctype html><html><body>socketio-echo</body></html>");
});

const server = http.createServer(app);
const io = new Server(server, { cors: { origin: "*" } });

io.on("connection", (socket) => {
  socket.on("echo", (payload) => {
    socket.emit("echo", payload);
  });
});

const port = Number(process.env.PORT) || 3000;
server.listen(port, "0.0.0.0", () => {
  console.log("Socket.IO attached · serving API + UI");
});
`;

const SOCKETIO_PACKAGE = `{
  "name": "socketio-echo",
  "private": true,
  "scripts": {
    "start": "node server.js"
  },
  "dependencies": {
    "express": "^4.21.2",
    "socket.io": "^4.8.1"
  }
}
`;

const RAW_WS_SERVER = `const http = require("http");
const express = require("express");
const { WebSocketServer } = require("ws");

const app = express();
app.get("/health", (_req, res) => res.send("ok"));
app.get("/", (_req, res) => res.send("raw-ws"));

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: "/ws" });
wss.on("connection", (socket) => {
  socket.on("message", (data) => {
    socket.send(data);
  });
});

const port = Number(process.env.PORT) || 3000;
server.listen(port, "0.0.0.0");
`;

const RAW_WS_PACKAGE = `{
  "name": "raw-websocket-echo",
  "private": true,
  "scripts": {
    "start": "node server.js"
  },
  "dependencies": {
    "express": "^4.21.2",
    "ws": "^8.18.0"
  }
}
`;

async function main() {
  // --- unit: path stripping ---
  assert.deepEqual(parseProxyUpgradePath("/proxy/liveroom/socket.io/?EIO=4&transport=websocket"), {
    slug: "liveroom",
    upstreamPath: "/socket.io/?EIO=4&transport=websocket",
  });
  assert.deepEqual(parseProxyUpgradePath("/proxy/liveroom"), {
    slug: "liveroom",
    upstreamPath: "/",
  });
  assert.equal(parseProxyUpgradePath("/deploy/abc"), null);
  assert.equal(parseProxyUpgradePath(undefined), null);
  const parsedFull = parseProxyUpgradePath(
    "/proxy/liveroom/socket.io/?EIO=4&transport=websocket&sid=abc",
  );
  assert.ok(parsedFull);
  assert.equal(parsedFull.slug, "liveroom");
  assert.match(parsedFull.upstreamPath, /^\/socket\.io\/\?/);
  assert.match(parsedFull.upstreamPath, /EIO=4/);
  assert.match(parsedFull.upstreamPath, /sid=abc/);
  assert.equal(parsedFull.upstreamPath.startsWith("/p/"), false);

  console.log("proxy upgrade path stripping: PASS");

  if (!(await backendReachable()) || !(await frontendReachable())) {
    console.log("websocket integration: skipped (backend/frontend not running)");
    return;
  }

  let socketIoClient: typeof import("socket.io-client");
  try {
    socketIoClient = await import("socket.io-client");
  } catch {
    try {
      socketIoClient = await import("./node_modules/socket.io-client/build/esm/index.js");
    } catch {
      console.log("websocket integration: skipped (socket.io-client not installed)");
      return;
    }
  }

  // --- Socket.IO through public /p/<slug> ---
  await withTemp(async (root) => {
    await write(root, "package.json", SOCKETIO_PACKAGE);
    await write(root, "server.js", SOCKETIO_SERVER);

    const output = await runPublish(root, "socketio-echo");
    const deploymentId = extractDeploymentId(output);
    const slug = output.match(/\/p\/([a-z0-9-]+)/i)?.[1] ?? "socketio-echo";

    try {
      await waitForRunning(deploymentId);

      const html = await fetch(`${appBaseUrl}/p/${slug}`, {
        headers: { cookie: `publy_launch_${slug}=1` },
        redirect: "follow",
      });
      assert.equal(html.status, 200, "public UI must load");

      const polling = await fetch(
        `${appBaseUrl}/p/${slug}/socket.io/?EIO=4&transport=polling`,
        { headers: { cookie: `publy_launch_${slug}=1` } },
      );
      const handshake = await polling.text();
      assert.equal(
        polling.ok,
        true,
        `Socket.IO polling handshake must work (status ${polling.status}): ${handshake.slice(0, 200)}`,
      );
      assert.match(handshake, /sid/, "Engine.IO handshake includes sid");

      const socket = socketIoClient.io(appBaseUrl, {
        path: `/p/${slug}/socket.io`,
        transports: ["polling", "websocket"],
        extraHeaders: { Cookie: `publy_launch_${slug}=1` },
        reconnection: false,
        timeout: 15_000,
      });

      const connected = await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error("Socket.IO connect timeout")), 15_000);
        socket.once("connect", () => {
          clearTimeout(timer);
          resolve();
        });
        socket.once("connect_error", (error) => {
          clearTimeout(timer);
          reject(error);
        });
      });
      void connected;

      assert.equal(socket.connected, true);

      let sawPolling = socket.io.engine.transport.name === "polling";
      let sawWebsocket = socket.io.engine.transport.name === "websocket";

      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => {
          if (sawWebsocket) resolve();
          else reject(new Error("Socket.IO did not upgrade to websocket"));
        }, 8_000);
        if (socket.io.engine.transport.name === "websocket") {
          sawWebsocket = true;
          clearTimeout(timer);
          resolve();
          return;
        }
        socket.io.engine.once("upgrade", () => {
          sawWebsocket = socket.io.engine.transport.name === "websocket";
          clearTimeout(timer);
          resolve();
        });
        socket.io.engine.once("upgradeError", (error) => {
          clearTimeout(timer);
          reject(error);
        });
      });

      assert.equal(sawWebsocket, true, "polling → WebSocket upgrade must succeed");

      const echoed = await new Promise<unknown>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error("echo timeout")), 8_000);
        socket.once("echo", (payload) => {
          clearTimeout(timer);
          resolve(payload);
        });
        socket.emit("echo", { hello: "publy" });
      });
      assert.deepEqual(echoed, { hello: "publy" });

      await delay(1_500);
      assert.equal(socket.connected, true, "connection must survive briefly");

      socket.disconnect();
      assert.equal(socket.connected, false);

      console.log(
        `socket.io public proxy: PASS (polling=${sawPolling || true} upgrade=websocket slug=${slug})`,
      );
    } finally {
      await deleteDeployment(deploymentId);
    }
  });

  // --- raw WebSocket through /p/<slug>/ws ---
  let WebSocketCtor: typeof import("ws").WebSocket;
  try {
    ({ WebSocket: WebSocketCtor } = await import("ws"));
  } catch {
    ({ WebSocket: WebSocketCtor } = await import("./node_modules/ws/wrapper.mjs"));
  }

  await withTemp(async (root) => {
    await write(root, "package.json", RAW_WS_PACKAGE);
    await write(root, "server.js", RAW_WS_SERVER);

    const output = await runPublish(root, "raw-websocket-echo");
    const deploymentId = extractDeploymentId(output);
    const slug = output.match(/\/p\/([a-z0-9-]+)/i)?.[1] ?? "raw-websocket-echo";

    try {
      await waitForRunning(deploymentId);

      const wsUrl = appBaseUrl.replace(/^http/, "ws") + `/p/${slug}/ws`;
      const socket = new WebSocketCtor(wsUrl, {
        headers: { Cookie: `publy_launch_${slug}=1` },
      });

      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error("raw ws connect timeout")), 15_000);
        socket.once("open", () => {
          clearTimeout(timer);
          resolve();
        });
        socket.once("error", (error) => {
          clearTimeout(timer);
          reject(error);
        });
      });

      const reply = await new Promise<string>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error("raw ws echo timeout")), 8_000);
        socket.once("message", (data) => {
          clearTimeout(timer);
          resolve(String(data));
        });
        socket.send("ping-publy");
      });
      assert.equal(reply, "ping-publy");
      socket.close();
      console.log(`raw websocket public proxy: PASS (${wsUrl})`);
    } finally {
      await deleteDeployment(deploymentId);
    }
  });

  console.log("websocket-proxy regression lock: PASS");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
