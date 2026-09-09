import { withTransaction } from '../db/pool';
import { planRepository } from '../db/repositories/plan.repository';
import { PLAN_CATALOG } from './plan.catalog';
import { planService } from './plan.service';
import { auditRepository } from '../admin/audit.repository';
import {
  isUniqueViolation,
  UpgradeRequestError,
} from './upgrade-request.errors';
import { upgradeRequestRepository } from './upgrade-request.repository';
import type {
  AdminUpgradeRequest,
  PublicUpgradeRequest,
  UpgradeRequestStatus,
} from './upgrade-request.types';
import type { PlanRecord } from './plan.types';
import type { AdminListQuery, Paginated } from '../admin/admin.types';

const PUBLIC_PLAN_KEYS = new Set(PLAN_CATALOG.map((plan) => plan.key));

export class UpgradeRequestService {
  async create(userId: string, requestedPlanKey: string): Promise<PublicUpgradeRequest> {
    const requestedKey = requestedPlanKey.trim().toUpperCase();
    if (!PUBLIC_PLAN_KEYS.has(requestedKey)) {
      throw new UpgradeRequestError(
        'INVALID_REQUESTED_PLAN',
        'Requested plan is not available.',
        400,
      );
    }

    const [current, requested] = await Promise.all([
      planService.getUserPlan(userId),
      planRepository.getByKey(requestedKey),
    ]);
    if (!requested) {
      throw new UpgradeRequestError(
        'INVALID_REQUESTED_PLAN',
        'Requested plan is not available.',
        400,
      );
    }

    if (requested.key === current.key) {
      throw new UpgradeRequestError(
        'CANNOT_REQUEST_CURRENT_PLAN',
        'You are already on this plan.',
        400,
      );
    }

    if (planRank(requested) <= planRank(current)) {
      throw new UpgradeRequestError(
        'PLAN_DOWNGRADE_NOT_ALLOWED_FOR_REQUEST',
        'Upgrade requests cannot move you to a lower plan.',
        400,
      );
    }

    try {
      const created = await withTransaction(async (client) => {
        await client.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', [
          userId,
        ]);
        const pending = await upgradeRequestRepository.getPendingForUser(
          userId,
          client,
        );
        if (pending) {
          throw new UpgradeRequestError(
            'UPGRADE_REQUEST_ALREADY_PENDING',
            'You already have an upgrade request pending.',
            409,
          );
        }

        return upgradeRequestRepository.insertPending(
          {
            userId,
            currentPlanId: current.id,
            requestedPlanId: requested.id,
          },
          client,
        );
      });

      return {
        id: created.id,
        status: created.status,
        currentPlan: { key: current.key, displayName: current.displayName },
        requestedPlan: { key: requested.key, displayName: requested.displayName },
        createdAt: created.createdAt,
        resolvedAt: null,
      };
    } catch (error) {
      if (error instanceof UpgradeRequestError) {
        throw error;
      }
      if (isUniqueViolation(error)) {
        throw new UpgradeRequestError(
          'UPGRADE_REQUEST_ALREADY_PENDING',
          'You already have an upgrade request pending.',
          409,
        );
      }
      throw error;
    }
  }

  async listMine(userId: string): Promise<{
    pending: PublicUpgradeRequest | null;
    latest: PublicUpgradeRequest | null;
    requests: PublicUpgradeRequest[];
  }> {
    const requests = await upgradeRequestRepository.listForUser(userId);
    return {
      pending: requests.find((item) => item.status === 'PENDING') ?? null,
      latest: requests[0] ?? null,
      requests,
    };
  }

  async listAdmin(
    query: AdminListQuery & { status?: UpgradeRequestStatus },
  ): Promise<Paginated<AdminUpgradeRequest>> {
    return upgradeRequestRepository.listAdmin(query);
  }

  async getAdmin(requestId: string): Promise<AdminUpgradeRequest | undefined> {
    return upgradeRequestRepository.getAdminById(requestId);
  }

  async approve(adminUserId: string, requestId: string): Promise<AdminUpgradeRequest> {
    return this.resolve(adminUserId, requestId, 'APPROVED');
  }

  async reject(
    adminUserId: string,
    requestId: string,
    note?: string,
  ): Promise<AdminUpgradeRequest> {
    return this.resolve(adminUserId, requestId, 'REJECTED', note);
  }

  private async resolve(
    adminUserId: string,
    requestId: string,
    status: 'APPROVED' | 'REJECTED',
    note?: string,
  ): Promise<AdminUpgradeRequest> {
    await withTransaction(async (client) => {
      const request = await upgradeRequestRepository.lockById(requestId, client);
      if (!request) {
        throw new UpgradeRequestError(
          'UPGRADE_REQUEST_NOT_FOUND',
          'Upgrade request not found.',
          404,
        );
      }
      if (request.status !== 'PENDING') {
        throw new UpgradeRequestError(
          'UPGRADE_REQUEST_NOT_PENDING',
          'This upgrade request has already been resolved.',
          409,
        );
      }

      await client.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', [
        request.userId,
      ]);

      const requestedPlan = await planRepository.getById(
        request.requestedPlanId,
        client,
      );
      if (!requestedPlan) {
        throw new UpgradeRequestError(
          'PLAN_NOT_FOUND',
          'Requested plan is not available.',
          400,
        );
      }

      const currentPlan = await planRepository.getForUser(request.userId, client);

      if (status === 'APPROVED') {
        await planRepository.updateUserPlan(
          request.userId,
          requestedPlan.id,
          client,
        );
      }

      const updated = await upgradeRequestRepository.resolve(
        {
          id: request.id,
          status,
          resolvedByUserId: adminUserId,
          resolutionNote: note?.trim().slice(0, 500) || null,
        },
        client,
      );
      if (!updated) {
        throw new UpgradeRequestError(
          'UPGRADE_REQUEST_NOT_PENDING',
          'This upgrade request has already been resolved.',
          409,
        );
      }

      await auditRepository.insert(
        {
          adminUserId,
          action:
            status === 'APPROVED'
              ? 'UPGRADE_REQUEST_APPROVED'
              : 'UPGRADE_REQUEST_REJECTED',
          targetType: 'UPGRADE_REQUEST',
          targetId: request.id,
          beforeState: { plan: currentPlan?.key ?? null, status: request.status },
          afterState: {
            plan:
              status === 'APPROVED'
                ? requestedPlan.key
                : currentPlan?.key ?? null,
            status,
          },
          metadata: { userId: request.userId },
        },
        client,
      );
    });

    const detail = await upgradeRequestRepository.getAdminById(requestId);
    if (!detail) {
      throw new UpgradeRequestError(
        'UPGRADE_REQUEST_NOT_FOUND',
        'Upgrade request not found.',
        404,
      );
    }
    return detail;
  }
}

export const upgradeRequestService = new UpgradeRequestService();

export function planRank(
  plan: Pick<PlanRecord, 'maxProjects' | 'maxTotalStorageBytes'>,
): number {
  return plan.maxProjects * 1_000_000 + Math.min(plan.maxTotalStorageBytes, 999_999);
}

export function isPublicPlanKey(key: string): boolean {
  return PUBLIC_PLAN_KEYS.has(key.trim().toUpperCase());
}
