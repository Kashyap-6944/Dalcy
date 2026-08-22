/**
 * Project controller.
 *
 * Read models for the dashboard, plus PATCH for Share Page publish metadata.
 * Deployment lifecycle mutations still flow through upload / orchestrate / manage.
 */
import type { Request, Response } from 'express';
import {
  projectRegistry,
  type ProjectMetadataPatch,
} from '../services/project-registry.service';

/** GET /projects */
export function listProjects(_req: Request, res: Response): void {
  res.status(200).json({
    success: true,
    projects: projectRegistry.list(),
  });
}

/** GET /projects/:projectId */
export function getProject(req: Request, res: Response): void {
  const projectId = readProjectId(req);
  const project = projectId ? projectRegistry.get(projectId) : undefined;

  if (!project) {
    res.status(404).json({
      success: false,
      error: `Project "${projectId ?? ''}" not found.`,
    });
    return;
  }

  res.status(200).json({
    success: true,
    project,
  });
}

/** GET /projects/:projectId/deployments — history, newest number first. */
export function listProjectDeployments(req: Request, res: Response): void {
  const projectId = readProjectId(req);
  const project = projectId ? projectRegistry.get(projectId) : undefined;

  if (!project || !projectId) {
    res.status(404).json({
      success: false,
      error: `Project "${projectId ?? ''}" not found.`,
    });
    return;
  }

  res.status(200).json({
    success: true,
    project,
    deployments: projectRegistry.listDeployments(projectId),
  });
}

/**
 * PATCH /projects/:projectId
 * Updates Share Page publish metadata (title, description, icon, cover, author).
 */
export function updateProjectMetadata(req: Request, res: Response): void {
  const projectId = readProjectId(req);

  if (!projectId || !projectRegistry.get(projectId)) {
    res.status(404).json({
      success: false,
      error: `Project "${projectId ?? ''}" not found.`,
    });
    return;
  }

  const patch = readMetadataPatch(req.body);

  if (!patch) {
    res.status(400).json({
      success: false,
      error:
        'Provide at least one of: title, description, icon, cover, publishedBy.',
    });
    return;
  }

  projectRegistry.updateMetadata(projectId, patch);
  const project = projectRegistry.get(projectId);

  res.status(200).json({
    success: true,
    project,
  });
}

function readProjectId(req: Request): string | undefined {
  const raw = req.params.projectId;
  return (Array.isArray(raw) ? raw[0] : raw)?.trim();
}

function readMetadataPatch(body: unknown): ProjectMetadataPatch | null {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return null;
  }

  const raw = body as Record<string, unknown>;
  const patch: ProjectMetadataPatch = {};

  for (const key of [
    'title',
    'description',
    'icon',
    'cover',
    'publishedBy',
  ] as const) {
    if (!(key in raw)) continue;
    const value = raw[key];
    if (value === null) {
      patch[key] = null;
    } else if (typeof value === 'string') {
      patch[key] = value;
    } else {
      return null;
    }
  }

  return Object.keys(patch).length > 0 ? patch : null;
}
