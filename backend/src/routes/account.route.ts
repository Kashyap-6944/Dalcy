import { Router } from 'express';
import {
  createUpgradeRequest,
  getAccountUsage,
  listUpgradeRequests,
} from '../controllers/account.controller';

const accountRouter: Router = Router();

accountRouter.get('/account/usage', getAccountUsage);
accountRouter.get('/account/upgrade-requests', listUpgradeRequests);
accountRouter.post('/account/upgrade-requests', createUpgradeRequest);

export default accountRouter;
