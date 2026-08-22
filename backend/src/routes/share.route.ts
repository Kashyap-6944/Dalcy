import { Router } from 'express';
import {
  resolveShare,
  serveShareAsset,
} from '../controllers/share.controller';

const shareRouter: Router = Router();

shareRouter.get('/share/:slug/asset', serveShareAsset);
shareRouter.get('/share/:slug', resolveShare);

export default shareRouter;
