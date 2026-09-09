import { createHash, randomBytes } from 'node:crypto';
import type { Request, Response } from 'express';
import { env } from '../config/env';
import { query } from '../db/pool';
import { userRepository } from './user.repository';
import type { UserRecord } from './user.types';

export const SESSION_COOKIE_NAME = env.cookieName;

type SessionRow = {
  id: string;
  user_id: string;
  created_at: Date;
  expires_at: Date;
  revoked_at: Date | null;
};

export class SessionService {
  async create(userId: string): Promise<string> {
    const token = randomBytes(32).toString('hex');
    const tokenHash = hashToken(token);
    const expiresAt = new Date(
      Date.now() + env.sessionTtlDays * 24 * 60 * 60 * 1000,
    ).toISOString();

    await query(
      `
      INSERT INTO sessions (id, user_id, created_at, expires_at)
      VALUES ($1, $2, now(), $3)
      `,
      [tokenHash, userId, expiresAt],
    );

    return token;
  }

  async resolveUser(token: string | undefined): Promise<UserRecord | undefined> {
    if (!token) {
      return undefined;
    }

    const tokenHash = hashToken(token);
    const result = await query<SessionRow>(
      `
      SELECT id, user_id, created_at, expires_at, revoked_at
      FROM sessions
      WHERE id = $1
      `,
      [tokenHash],
    );
    const row = result.rows[0];

    if (!row || row.revoked_at || row.expires_at.getTime() <= Date.now()) {
      return undefined;
    }

    return userRepository.getById(row.user_id);
  }

  async revoke(token: string | undefined): Promise<void> {
    if (!token) {
      return;
    }

    await query(
      `UPDATE sessions SET revoked_at = now() WHERE id = $1 AND revoked_at IS NULL`,
      [hashToken(token)],
    );
  }

  readToken(req: Request): string | undefined {
    const cookie = readCookie(req, SESSION_COOKIE_NAME);
    if (cookie) {
      return cookie;
    }

    const header = req.header('authorization');
    if (header?.toLowerCase().startsWith('bearer ')) {
      const token = header.slice(7).trim();
      return token.length > 0 ? token : undefined;
    }

    return undefined;
  }

  setCookie(res: Response, token: string): void {
    res.append('Set-Cookie', serializeCookie(SESSION_COOKIE_NAME, token, {
      maxAge: env.sessionTtlDays * 24 * 60 * 60,
    }));
  }

  clearCookie(res: Response): void {
    res.append('Set-Cookie', serializeCookie(SESSION_COOKIE_NAME, '', {
      maxAge: 0,
    }));
  }
}

export const sessionService = new SessionService();

function hashToken(token: string): string {
  return createHash('sha256')
    .update(`${env.sessionSecret}:${token}`)
    .digest('hex');
}

function readCookie(req: Request, name: string): string | undefined {
  const header = req.header('cookie');
  if (!header) {
    return undefined;
  }

  for (const part of header.split(';')) {
    const trimmed = part.trim();
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    if (key === name) {
      return decodeURIComponent(trimmed.slice(eq + 1));
    }
  }

  return undefined;
}

function serializeCookie(
  name: string,
  value: string,
  options: { maxAge: number },
): string {
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${Math.max(0, Math.floor(options.maxAge))}`,
    `SameSite=${capitalizeSameSite(env.cookieSameSite)}`,
  ];

  if (env.cookieSecure || env.cookieSameSite === 'none') {
    parts.push('Secure');
  }

  return parts.join('; ');
}

function capitalizeSameSite(value: 'lax' | 'strict' | 'none'): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}
