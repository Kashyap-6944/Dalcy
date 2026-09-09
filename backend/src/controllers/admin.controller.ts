import type { Request, Response } from 'express';
import { adminActionService } from '../admin/admin-actions.service';
import { AdminNotFoundError } from '../admin/admin.errors';
import { adminService } from '../admin/admin.service';
import { currentUserContext } from '../identity/current-user.context';
import { parsePage, parsePageSize, parseSearch } from '../admin/pagination';
import { toPublicDeployment } from '../http/public-deployment';
import {
  toUpgradeRequestResponse,
  UpgradeRequestError,
} from '../plans/upgrade-request.errors';
import { upgradeRequestService } from '../plans/upgrade-request.service';
import type { DeploymentStatus } from '../services/deployment-registry.service';
import type { UpgradeRequestStatus } from '../plans/upgrade-request.types';

const DEPLOYMENT_STATUSES = new Set<DeploymentStatus>([
  'UPLOADED',
  'ANALYZED',
  'PLANNED',
  'BUILDING',
  'RUNNING',
  'STOPPED',
  'FAILED',
  'DELETED',
]);

/** GET /admin/overview */
export async function getOverview(
  _req: Request,
  res: Response,
): Promise<void> {
  const overview = await adminService.getOverview();
  res.status(200).json({ success: true, overview });
}

/** GET /admin/users */
export async function listUsers(req: Request, res: Response): Promise<void> {
  const result = await adminService.listUsers(readListQuery(req));
  res.status(200).json({ success: true, ...result });
}

/** GET /admin/users/:userId */
export async function getUser(req: Request, res: Response): Promise<void> {
  const userId = String(req.params.userId ?? '');
  const user = await adminService.getUser(userId);
  if (!user) {
    writeNotFound(res, 'User not found.');
    return;
  }
  res.status(200).json({ success: true, user });
}

/** GET /admin/projects */
export async function listProjects(req: Request, res: Response): Promise<void> {
  const result = await adminService.listProjects(readListQuery(req));
  res.status(200).json({ success: true, ...result });
}

/** GET /admin/projects/:projectId */
export async function getProject(req: Request, res: Response): Promise<void> {
  const projectId = String(req.params.projectId ?? '');
  const project = await adminService.getProject(projectId);
  if (!project) {
    writeNotFound(res, 'Project not found.');
    return;
  }
  res.status(200).json({ success: true, project });
}

/** GET /admin/deployments */
export async function listDeployments(
  req: Request,
  res: Response,
): Promise<void> {
  const result = await adminService.listDeployments({
    ...readListQuery(req),
    status: readStatus(req.query.status),
    userId: readUuid(req.query.user ?? req.query.userId),
    projectId: readUuid(req.query.project ?? req.query.projectId),
    planKey: readPlanKey(req.query.plan),
  });
  res.status(200).json({ success: true, ...result });
}

/** GET /admin/failures */
export async function listFailures(req: Request, res: Response): Promise<void> {
  const result = await adminService.listFailures(readListQuery(req));
  res.status(200).json({ success: true, ...result });
}

/** GET /admin/deployments/:deploymentId */
export async function getDeployment(
  req: Request,
  res: Response,
): Promise<void> {
  const deploymentId = String(req.params.deploymentId ?? '');
  const deployment = await adminService.getDeployment(deploymentId);
  if (!deployment) {
    writeNotFound(res, 'Deployment not found.');
    return;
  }
  res.status(200).json({ success: true, deployment });
}

/** GET /admin/upgrade-requests */
export async function listUpgradeRequests(
  req: Request,
  res: Response,
): Promise<void> {
  const result = await upgradeRequestService.listAdmin({
    ...readListQuery(req),
    status: readUpgradeStatus(req.query.status),
  });
  res.status(200).json({ success: true, ...result });
}

/** GET /admin/upgrade-requests/:requestId */
export async function getUpgradeRequest(
  req: Request,
  res: Response,
): Promise<void> {
  const request = await upgradeRequestService.getAdmin(
    String(req.params.requestId ?? ''),
  );
  if (!request) {
    writeNotFound(res, 'Upgrade request not found.');
    return;
  }
  res.status(200).json({ success: true, request });
}

/** POST /admin/upgrade-requests/:requestId/approve */
export async function approveUpgradeRequest(
  req: Request,
  res: Response,
): Promise<void> {
  await handleUpgradeWrite(res, () =>
    upgradeRequestService.approve(
      requireAdminId(),
      String(req.params.requestId ?? ''),
    ),
  );
}

/** POST /admin/upgrade-requests/:requestId/reject */
export async function rejectUpgradeRequest(
  req: Request,
  res: Response,
): Promise<void> {
  const note =
    typeof req.body?.note === 'string' ? req.body.note : undefined;
  await handleUpgradeWrite(res, () =>
    upgradeRequestService.reject(
      requireAdminId(),
      String(req.params.requestId ?? ''),
      note,
    ),
  );
}

/** POST /admin/users/:userId/plan */
export async function changeUserPlan(
  req: Request,
  res: Response,
): Promise<void> {
  await handleUpgradeWrite(
    res,
    async () =>
      adminActionService.changeUserPlan(
        String(req.params.userId ?? ''),
        String(req.body?.plan ?? req.body?.requestedPlan ?? ''),
      ),
    'user',
  );
}

/** POST /admin/deployments/:deploymentId/stop */
export async function stopAdminDeployment(
  req: Request,
  res: Response,
): Promise<void> {
  await handleLifecycle(req, res, 'stop');
}

/** POST /admin/deployments/:deploymentId/restart */
export async function restartAdminDeployment(
  req: Request,
  res: Response,
): Promise<void> {
  await handleLifecycle(req, res, 'restart');
}

/** GET /admin/audit-logs */
export async function listAuditLogs(req: Request, res: Response): Promise<void> {
  const result = await adminActionService.listAuditLogs(readListQuery(req));
  res.status(200).json({ success: true, ...result });
}

async function handleUpgradeWrite(
  res: Response,
  work: () => Promise<unknown>,
  envelope: 'request' | 'user' = 'request',
): Promise<void> {
  try {
    const value = await work();
    if (envelope === 'user') {
      res.status(200).json({ success: true, user: value });
      return;
    }
    res.status(200).json({ success: true, request: value });
  } catch (error) {
    if (error instanceof UpgradeRequestError) {
      res.status(error.statusCode).json(toUpgradeRequestResponse(error));
      return;
    }
    if (error instanceof AdminNotFoundError) {
      res.status(error.statusCode).json({
        success: false,
        code: error.code,
        error: error.message,
      });
      return;
    }
    throw error;
  }
}

async function handleLifecycle(
  req: Request,
  res: Response,
  operation: 'stop' | 'restart',
): Promise<void> {
  const deploymentId = String(req.params.deploymentId ?? '').trim();
  if (!deploymentId) {
    res.status(400).json({
      success: false,
      error: 'deploymentId is required.',
    });
    return;
  }

  const result =
    operation === 'stop'
      ? await adminActionService.stopDeployment(deploymentId)
      : await adminActionService.restartDeployment(deploymentId);

  if (!result.success) {
    res.status(result.notFound ? 404 : 500).json(result);
    return;
  }
  res.status(200).json({
    ...result,
    deployment: toPublicDeployment(result.deployment),
  });
}

function requireAdminId(): string {
  return currentUserContext.getCurrentUser().id;
}

function readUpgradeStatus(value: unknown): UpgradeRequestStatus | undefined {
  const status = String(value ?? '').trim().toUpperCase();
  if (
    status === 'PENDING' ||
    status === 'APPROVED' ||
    status === 'REJECTED' ||
    status === 'CANCELLED'
  ) {
    return status;
  }
  return undefined;
}

function readListQuery(req: Request) {
  const page = parsePage(req.query.page);
  const pageSize = parsePageSize(req.query.pageSize);
  return {
    page,
    pageSize,
    offset: (page - 1) * pageSize,
    search: parseSearch(req.query.q ?? req.query.search),
  };
}

function readStatus(value: unknown): DeploymentStatus | undefined {
  const status = String(value ?? '').trim().toUpperCase();
  if (!status) {
    return undefined;
  }
  return DEPLOYMENT_STATUSES.has(status as DeploymentStatus)
    ? (status as DeploymentStatus)
    : undefined;
}

function readPlanKey(value: unknown): string | undefined {
  const key = String(value ?? '').trim().toUpperCase();
  return key || undefined;
}

function readUuid(value: unknown): string | undefined {
  const id = String(value ?? '').trim();
  return id || undefined;
}

function writeNotFound(res: Response, error: string): void {
  res.status(404).json({
    success: false,
    code: 'NOT_FOUND',
    error,
  });
}
