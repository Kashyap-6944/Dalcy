/**
 * Privileged write actions. Quota is not reimplemented here — changing
 * users.plan_id is enough for QuotaService to apply new limits later.
 */
import { AdminNotFoundError } from './admin.errors';
import { withTransaction } from '../db/pool';
import { planRepository } from '../db/repositories/plan.repository';
import { currentUserContext } from '../identity/current-user.context';
import { UpgradeRequestError } from '../plans/upgrade-request.errors';
import { isPublicPlanKey } from '../plans/upgrade-request.service';
import { upgradeRequestRepository } from '../plans/upgrade-request.repository';
import {
  deploymentActivity,
  type DeploymentActivityStage,
} from '../services/deployment-activity.service';
import { deploymentLog } from '../services/deployment-log.service';
import { deploymentManagement } from '../services/deployment-management.service';
import { deploymentRegistry } from '../services/deployment-registry.service';
import { auditRepository } from './audit.repository';
import type { AdminAuditLogRecord } from './audit.types';
import type { AdminListQuery, AdminUserDetail, Paginated } from './admin.types';
import { adminService } from './admin.service';

export class AdminActionService {
  async changeUserPlan(
    userId: string,
    planKey: string,
  ): Promise<AdminUserDetail> {
    const admin = currentUserContext.getCurrentUser();
    const key = planKey.trim().toUpperCase();
    if (!isPublicPlanKey(key)) {
      throw new UpgradeRequestError(
        'PLAN_NOT_FOUND',
        'Plan is not available.',
        400,
      );
    }

    const targetPlan = await planRepository.getByKey(key);
    if (!targetPlan) {
      throw new UpgradeRequestError(
        'PLAN_NOT_FOUND',
        'Plan is not available.',
        400,
      );
    }

    await withTransaction(async (client) => {
      const locked = await client.query<{ id: string; plan_id: string }>(
        `SELECT id, plan_id FROM users WHERE id = $1 FOR UPDATE`,
        [userId],
      );
      const user = locked.rows[0];
      if (!user) {
        throw new AdminNotFoundError('User not found.');
      }

      const previous = await planRepository.getById(user.plan_id, client);
      if (user.plan_id === targetPlan.id) {
        return;
      }

      await planRepository.updateUserPlan(userId, targetPlan.id, client);

      const pending = await upgradeRequestRepository.getPendingForUser(
        userId,
        client,
      );
      if (pending) {
        await upgradeRequestRepository.resolve(
          {
            id: pending.id,
            status: 'CANCELLED',
            resolvedByUserId: admin.id,
            resolutionNote: 'Cancelled because an administrator changed the plan.',
          },
          client,
        );
        await auditRepository.insert(
          {
            adminUserId: admin.id,
            action: 'UPGRADE_REQUEST_CANCELLED',
            targetType: 'UPGRADE_REQUEST',
            targetId: pending.id,
            beforeState: { status: 'PENDING' },
            afterState: { status: 'CANCELLED' },
            metadata: { userId, reason: 'USER_PLAN_CHANGED' },
          },
          client,
        );
      }

      await auditRepository.insert(
        {
          adminUserId: admin.id,
          action: 'USER_PLAN_CHANGED',
          targetType: 'USER',
          targetId: userId,
          beforeState: { plan: previous?.key ?? null },
          afterState: { plan: targetPlan.key },
        },
        client,
      );
    });

    const updated = await adminService.getUser(userId);
    if (!updated) {
      throw new AdminNotFoundError('User not found.');
    }
    return updated;
  }

  async stopDeployment(deploymentId: string) {
    return this.runLifecycle(deploymentId, 'stop');
  }

  async restartDeployment(deploymentId: string) {
    return this.runLifecycle(deploymentId, 'restart');
  }

  async listAuditLogs(
    query: AdminListQuery,
  ): Promise<Paginated<AdminAuditLogRecord>> {
    return auditRepository.list(query);
  }

  private async runLifecycle(
    deploymentId: string,
    operation: 'stop' | 'restart',
  ) {
    const admin = currentUserContext.getCurrentUser();
    const record = deploymentRegistry.get(deploymentId);
    if (!record) {
      return {
        success: false as const,
        notFound: true,
        error: `Deployment "${deploymentId}" not found.`,
        logs: [] as string[],
      };
    }

    const beforeStatus = record.status;
    const activity: {
      startedStage: DeploymentActivityStage;
      startedMessage: string;
      completedStage: DeploymentActivityStage;
      completedMessage: string;
    } =
      operation === 'stop'
        ? {
            startedStage: 'STOPPING',
            startedMessage: 'Deployment stopping',
            completedStage: 'STOPPED',
            completedMessage: 'Deployment stopped',
          }
        : {
            startedStage: 'RESTARTING',
            startedMessage: 'Deployment restarting',
            completedStage: 'RESTARTED',
            completedMessage: 'Deployment restarted',
          };

    deploymentActivity.record({
      deploymentId,
      stage: activity.startedStage,
      level: 'INFO',
      message: activity.startedMessage,
      metadata: { operation, actor: 'admin' },
    });

    const result =
      operation === 'stop'
        ? await deploymentManagement.stop(deploymentId)
        : await deploymentManagement.restart(deploymentId);

    if (!result.success) {
      deploymentLog.write({
        deploymentId,
        source: 'SYSTEM',
        level: 'ERROR',
        message: `${operation} failed: ${result.error}`,
      });
      deploymentActivity.record({
        deploymentId,
        stage: 'FAILED',
        level: 'ERROR',
        message: result.error,
        metadata: { operation, actor: 'admin' },
      });
      return result;
    }

    deploymentActivity.record({
      deploymentId,
      stage: activity.completedStage,
      level: 'SUCCESS',
      message: activity.completedMessage,
      metadata: { operation, actor: 'admin' },
    });

    await auditRepository.insert({
      adminUserId: admin.id,
      action: operation === 'stop' ? 'DEPLOYMENT_STOPPED' : 'DEPLOYMENT_RESTARTED',
      targetType: 'DEPLOYMENT',
      targetId: deploymentId,
      beforeState: { status: beforeStatus },
      afterState: { status: result.deployment.status },
      metadata: {
        containerName: result.deployment.containerName,
        imageName: result.deployment.imageName,
        hostPort: result.deployment.hostPort,
      },
    });

    return result;
  }
}

export const adminActionService = new AdminActionService();
