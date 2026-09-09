/**
 * Canonical public URL construction.
 *
 * Share links, API responses, and CLI output must all use this origin.
 * Never derive a public application URL from a Docker host port.
 */
import { env } from './env';

/** Public site origin with no trailing slash. */
export function publicOrigin(): string {
  return env.publicAppBaseUrl;
}

/** Canonical browser URL — Publy edge `/p/<slug>`, not a Docker port. */
export function buildPublicUrl(shareSlug: string): string {
  const slug = shareSlug.trim().replace(/^\/+|\/+$/g, '').toLowerCase();
  return `${env.publicAppBaseUrl}/p/${slug}`;
}
