import type { Request, Response } from 'express';
import { planService } from '../plans/plan.service';

/** GET /plans — public catalog for the pricing page. */
export async function listPublicPlans(
  _req: Request,
  res: Response,
): Promise<void> {
  const plans = await planService.listPublicPlans();
  res.status(200).json({
    success: true,
    plans: plans.map((plan) => ({
      key: plan.key,
      displayName: plan.displayName,
      limits: {
        maxProjects: plan.maxProjects,
        maxTotalStorageBytes: plan.maxTotalStorageBytes,
        maxUploadBytes: plan.maxUploadBytes,
      },
    })),
  });
}
