/**
 * Public share HTTP adapter.
 *
 * Resolves permanent project share slugs for the /p/<slug> Share Page,
 * and serves optional icon/cover assets from the live deployment's project tree.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import type { Request, Response } from 'express';
import { shareService } from '../services/share.service';
import { getDeployment } from '../services/upload.service';
import { toPublicDeployment } from '../http/public-deployment';

/** GET /share/:slug */
export function resolveShare(req: Request, res: Response): void {
  const slug = readSlug(req);

  if (!slug) {
    res.status(400).json({
      success: false,
      error: 'Share slug is required.',
    });
    return;
  }

  const resolved = shareService.resolve(slug);

  if (!resolved) {
    res.status(404).json({
      success: false,
      error: `Share "${slug}" not found.`,
    });
    return;
  }

  res.status(200).json({
    success: true,
    project: resolved.project,
    deployment: resolved.deployment
      ? toPublicDeployment(resolved.deployment)
      : null,
    targetUrl: resolved.targetUrl,
    published: resolved.published,
  });
}

/**
 * GET /share/:slug/asset?path=logo.png
 * Serves a file from the latest successful deployment's project directory.
 */
export async function serveShareAsset(
  req: Request,
  res: Response,
): Promise<void> {
  const slug = readSlug(req);
  const relativePath = typeof req.query.path === 'string' ? req.query.path : '';

  if (!slug || !relativePath) {
    res.status(400).json({
      success: false,
      error: 'Share slug and asset path are required.',
    });
    return;
  }

  if (
    relativePath.includes('..') ||
    relativePath.includes('\\') ||
    path.isAbsolute(relativePath)
  ) {
    res.status(400).json({
      success: false,
      error: 'Invalid asset path.',
    });
    return;
  }

  const resolved = shareService.resolve(slug);

  if (!resolved?.deployment) {
    res.status(404).json({
      success: false,
      error: 'Asset not found.',
    });
    return;
  }

  const record = getDeployment(resolved.deployment.deploymentId);

  if (!record?.projectPath) {
    res.status(404).json({
      success: false,
      error: 'Asset not found.',
    });
    return;
  }

  const absolute = path.resolve(record.projectPath, relativePath);
  const root = path.resolve(record.projectPath);

  if (!absolute.startsWith(root + path.sep) && absolute !== root) {
    res.status(400).json({
      success: false,
      error: 'Invalid asset path.',
    });
    return;
  }

  try {
    const data = await fs.readFile(absolute);
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.type(path.extname(absolute) || 'application/octet-stream');
    res.status(200).send(data);
  } catch {
    res.status(404).json({
      success: false,
      error: 'Asset not found.',
    });
  }
}

function readSlug(req: Request): string | undefined {
  const raw = req.params.slug;
  return (Array.isArray(raw) ? raw[0] : raw)?.trim().toLowerCase();
}
