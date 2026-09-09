import type { NextFunction, Request, Response } from 'express';
import { env } from '../config/env';
import { currentUserContext } from '../identity/current-user.context';
import { isAdminRole } from '../identity/user.types';
import { sessionService } from '../identity/session.service';

export async function attachSession(
  req: Request,
  _res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const token = sessionService.readToken(req);
    const user = await sessionService.resolveUser(token);
    if (!user) {
      next();
      return;
    }

    currentUserContext.run(user, () => {
      next();
    });
  } catch (error) {
    next(error);
  }
}

export function requireAuth(
  _req: Request,
  res: Response,
  next: NextFunction,
): void {
  const user = currentUserContext.tryGetCurrentUser();
  if (!user) {
    res.status(401).json({
      success: false,
      code: 'UNAUTHENTICATED',
      error: 'Authentication required',
    });
    return;
  }

  currentUserContext.run(user, () => {
    next();
  });
}

/**
 * Admin routes: authenticated + role ADMIN.
 * Future write actions should go through admin.service so they can record
 * admin user, action, target, and timestamp.
 */
export function requireAdmin(
  _req: Request,
  res: Response,
  next: NextFunction,
): void {
  const user = currentUserContext.tryGetCurrentUser();
  if (!user) {
    res.status(401).json({
      success: false,
      code: 'UNAUTHENTICATED',
      error: 'Authentication required',
    });
    return;
  }

  if (!isAdminRole(user.role)) {
    res.status(403).json({
      success: false,
      code: 'ADMIN_ACCESS_REQUIRED',
      error: 'Administrator access is required.',
    });
    return;
  }

  currentUserContext.run(user, () => {
    next();
  });
}

export function corsCredentials(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  const origin = req.header('origin');
  if (origin && env.frontendOrigins.includes(origin.replace(/\/$/, ''))) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Vary', 'Origin');
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Content-Type, Authorization',
    );
    res.setHeader(
      'Access-Control-Allow-Methods',
      'GET,POST,PATCH,PUT,DELETE,OPTIONS',
    );
  }

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }

  next();
}

const attempts = new Map<string, number[]>();
const WINDOW_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS = 20;

export function authRateLimit(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  const key = req.ip ?? req.socket.remoteAddress ?? 'unknown';
  const now = Date.now();
  const recent = (attempts.get(key) ?? []).filter((at) => now - at < WINDOW_MS);

  if (recent.length >= MAX_ATTEMPTS) {
    res.status(429).json({
      success: false,
      code: 'RATE_LIMITED',
      error: 'Too many attempts. Try again later.',
    });
    return;
  }

  recent.push(now);
  attempts.set(key, recent);
  next();
}
