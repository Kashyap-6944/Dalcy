import { DEFAULT_PLAN_KEY } from './plan.catalog';
import type { PlanRecord } from './plan.types';
import { planRepository } from '../db/repositories/plan.repository';

export class PlanService {
  async listPublicPlans(): Promise<PlanRecord[]> {
    return planRepository.listPublic();
  }

  async getUserPlan(userId: string): Promise<PlanRecord> {
    const plan = await planRepository.getForUser(userId);
    if (plan) {
      return plan;
    }

    const fallback = await planRepository.getByKey(DEFAULT_PLAN_KEY);
    if (!fallback) {
      throw new Error('Default plan is not seeded.');
    }
    return fallback;
  }
}

export const planService = new PlanService();
