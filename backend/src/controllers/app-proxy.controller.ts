/**
 * Application reverse-proxy HTTP + WebSocket adapter.
 *
 * Streams browser traffic through Publy to the project's RUNNING container.
 * Uses http-proxy so status, headers, cookies, bodies, and HTTP Upgrade
 * (WebSocket / Socket.IO) are preserved without buffering the full payload.
 *
 * Targets are always resolved from the project registry — never from
 * caller-supplied hosts.
 */
import type { IncomingMessage } from 'node:http';
import type { Socket } from 'node:net';
import httpProxy from 'http-proxy';
import type { NextFunction, Request, Response } from 'express';
import { deploymentLog } from '../services/deployment-log.service';
import {
  appProxyService,
  parseProxyUpgradePath,
} from '../services/app-proxy.service';

const proxy = httpProxy.createProxyServer({
  changeOrigin: true,
  xfwd: true,
  ws: true,
});

proxy.on('error', (error, _req, res) => {
  const response = res as Response & { destroy?: () => void };

  if (response && typeof response.writeHead === 'function' && !response.headersSent) {
    response.writeHead(502, { 'Content-Type': 'application/json' });
    response.end(
      JSON.stringify({
        success: false,
        error: 'Upstream application is unreachable.',
        code: 'BAD_GATEWAY',
        detail: error.message,
      }),
    );
    return;
  }

  if (response && typeof response.destroy === 'function') {
    try {
      response.destroy();
    } catch {
      // Socket already closed.
    }
  }
});

proxy.on('open', (proxySocket) => {
  proxySocket.on('error', () => {
    try {
      proxySocket.destroy();
    } catch {
      // Ignore.
    }
  });
});

/**
 * Mounted at `/proxy/:project` — Express has already stripped that prefix,
 * so `req.url` is the path the container should see.
 */
export function proxyApplication(
  req: Request,
  res: Response,
  _next: NextFunction,
): void {
  const projectSlug = readProjectSlug(req);

  if (!projectSlug) {
    res.status(404).json({
      success: false,
      error: 'Project not found.',
      code: 'PROJECT_NOT_FOUND',
    });
    return;
  }

  const resolved = appProxyService.resolve(projectSlug);

  if (!resolved.ok) {
    res.status(resolved.statusCode).json({
      success: false,
      error: resolved.error,
      code: resolved.code,
    });
    return;
  }

  if (!req.url || req.url.length === 0) {
    req.url = '/';
  }

  // Engine.IO listens on `/socket.io/` — a slash-less `/socket.io` 404s.
  req.url = withEngineIoTrailingSlash(req.url);

  proxy.web(req, res, {
    target: resolved.targetOrigin,
  });
}

function withEngineIoTrailingSlash(url: string): string {
  return url.replace(/^\/(socket\.io|engine\.io)(\?|$)/, '/$1/$2');
}

/**
 * HTTP Upgrade handler for the raw Node server (bypasses Express).
 * Same `/proxy/<slug>/...` path stripping as the HTTP proxy.
 */
export function handleAppProxyUpgrade(
  req: IncomingMessage,
  socket: Socket,
  head: Buffer,
): void {
  try {
    socket.on('error', () => {
      try {
        socket.destroy();
      } catch {
        // Ignore.
      }
    });

    const parsed = parseProxyUpgradePath(req.url);

    if (!parsed) {
      socket.destroy();
      return;
    }

    const resolved = appProxyService.resolve(parsed.slug);

    if (!resolved.ok) {
      failUpgrade(socket, resolved.statusCode, {
        success: false,
        error: resolved.error,
        code: resolved.code,
      });
      return;
    }

    deploymentLog.write({
      deploymentId: resolved.deploymentId,
      source: 'SYSTEM',
      level: 'INFO',
      message: [
        'WebSocket upgrade requested',
        `Project resolved: ${resolved.projectSlug}`,
        `Proxying upgrade to ${resolved.targetOrigin}${parsed.upstreamPath.split('?')[0]}`,
      ].join('\n'),
    });

    req.url = withEngineIoTrailingSlash(parsed.upstreamPath);
    appProxyService.trackSocket(resolved.deploymentId, socket);

    socket.once('close', () => {
      deploymentLog.write({
        deploymentId: resolved.deploymentId,
        source: 'SYSTEM',
        level: 'INFO',
        message: 'WebSocket closed',
      });
    });

    proxy.ws(req, socket, head, {
      target: resolved.targetOrigin,
    });

    deploymentLog.write({
      deploymentId: resolved.deploymentId,
      source: 'SYSTEM',
      level: 'SUCCESS',
      message: 'WebSocket connected',
    });
  } catch {
    try {
      socket.destroy();
    } catch {
      // Never crash the API process on a bad upgrade.
    }
  }
}

function failUpgrade(
  socket: Socket,
  statusCode: number,
  body: Record<string, unknown>,
): void {
  const payload = JSON.stringify(body);
  const statusText =
    statusCode === 404 ? 'Not Found' : statusCode === 503 ? 'Service Unavailable' : 'Error';

  try {
    socket.write(
      `HTTP/1.1 ${statusCode} ${statusText}\r\n` +
        'Connection: close\r\n' +
        'Content-Type: application/json\r\n' +
        `Content-Length: ${Buffer.byteLength(payload)}\r\n` +
        '\r\n' +
        payload,
    );
  } catch {
    // Ignore write failures on a half-closed socket.
  }

  try {
    socket.destroy();
  } catch {
    // Ignore.
  }
}

function readProjectSlug(req: Request): string | undefined {
  const raw = req.params.project;
  return (Array.isArray(raw) ? raw[0] : raw)?.trim().toLowerCase();
}
