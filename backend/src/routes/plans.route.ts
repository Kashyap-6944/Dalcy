import { Router } from 'express';
import { listPublicPlans } from '../controllers/plans.controller';

const plansRouter: Router = Router();

plansRouter.get('/plans', listPublicPlans);

export default plansRouter;
