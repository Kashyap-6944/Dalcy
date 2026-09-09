import { planRepository } from '../db/repositories/plan.repository';
import { planService } from './plan.service';
import type { AccountUsage, UserUsage } from './plan.types';

export class UsageService {
  async getUsage(userId: string): Promise<UserUsage> {
    return planRepository.getUsage(userId);
  }

  async getAccountUsage(userId: string): Promise<AccountUsage> {
    const [plan, usage] = await Promise.all([
      planService.getUserPlan(userId),
      planRepository.getUsage(userId),
    ]);

    return {
      plan: {
        key: plan.key,
        displayName: plan.displayName,
      },
      usage: {
        projects: usage.projectCount,
        storageBytes: usage.storageBytes,
      },
      limits: {
        maxProjects: plan.maxProjects,
        maxTotalStorageBytes: plan.maxTotalStorageBytes,
        maxUploadBytes: plan.maxUploadBytes,
      },
      remainingProjects: Math.max(0, plan.maxProjects - usage.projectCount),
      remainingStorageBytes: Math.max(
        0,
        plan.maxTotalStorageBytes - usage.storageBytes,
      ),
    };
  }
}

export const usageService = new UsageService();
