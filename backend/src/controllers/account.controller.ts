import type { Request, Response } from 'express';
import { currentUserContext } from '../identity/current-user.context';
import { usageService } from '../plans/usage.service';
import {
  toUpgradeRequestResponse,
  UpgradeRequestError,
} from '../plans/upgrade-request.errors';
import { upgradeRequestService } from '../plans/upgrade-request.service';

/** GET /account/usage */
export async function getAccountUsage(
  _req: Request,
  res: Response,
): Promise<void> {
  const user = currentUserContext.getCurrentUser();
  const account = await usageService.getAccountUsage(user.id);
  res.status(200).json({
    success: true,
    ...account,
  });
}

/** GET /account/upgrade-requests */
export async function listUpgradeRequests(
  _req: Request,
  res: Response,
): Promise<void> {
  const user = currentUserContext.getCurrentUser();
  const result = await upgradeRequestService.listMine(user.id);
  res.status(200).json({ success: true, ...result });
}

/** POST /account/upgrade-requests */
export async function createUpgradeRequest(
  req: Request,
  res: Response,
): Promise<void> {
  const user = currentUserContext.getCurrentUser();
  const requestedPlan = String(
    req.body?.requestedPlan ?? req.body?.plan ?? '',
  );
  try {
    const request = await upgradeRequestService.create(user.id, requestedPlan);
    res.status(201).json({ success: true, request });
  } catch (error) {
    if (error instanceof UpgradeRequestError) {
      res.status(error.statusCode).json(toUpgradeRequestResponse(error));
      return;
    }
    throw error;
  }
}
