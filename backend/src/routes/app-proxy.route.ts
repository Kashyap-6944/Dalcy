import { Router } from 'express';
import { proxyApplication } from '../controllers/app-proxy.controller';

/**
 * Transparent application edge mounted at `/proxy/:project`.
 *
 * After Express strips the mount prefix, `req.url` is the container path
 * (`/` or `/api/users`). The controller reads `:project` from `req.params`.
 */
const appProxyRouter: Router = Router({ mergeParams: true });

appProxyRouter.use(proxyApplication);

export default appProxyRouter;
