import type { NextFunction, Request, Response } from 'express';

type Bucket = { count: number; resetAt: number };

const buckets = new Map<string, Bucket>();

/**
 * Tiny process-local limiter for signup/login. Enough for beta; not a WAF.
 */
export function rateLimit({
  windowMs,
  max,
  key,
}: {
  windowMs: number;
  max: number;
  key: string;
}) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const id = `${key}:${req.ip ?? 'unknown'}`;
    const now = Date.now();
    const existing = buckets.get(id);

    if (!existing || existing.resetAt <= now) {
      buckets.set(id, { count: 1, resetAt: now + windowMs });
      next();
      return;
    }

    existing.count += 1;
    if (existing.count > max) {
      res.status(429).json({
        success: false,
        code: 'RATE_LIMITED',
        error: 'Too many attempts. Try again later.',
      });
      return;
    }

    next();
  };
}
