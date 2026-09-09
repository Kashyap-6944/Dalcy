import { Router } from 'express';
import {
  getCurrentAuthenticatedUser,
  loginUser,
  logoutUser,
  signupUser,
} from '../controllers/auth.controller';
import { authRateLimit, requireAuth } from '../middleware/auth.middleware';

const authRouter: Router = Router();

authRouter.post('/signup', authRateLimit, signupUser);
authRouter.post('/login', authRateLimit, loginUser);
authRouter.post('/logout', logoutUser);
authRouter.get('/me', requireAuth, getCurrentAuthenticatedUser);

export default authRouter;
