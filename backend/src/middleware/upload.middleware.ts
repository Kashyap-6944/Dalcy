/**
 * Upload middleware.
 *
 * Responsibility: accept a single multipart field named `project`, enforce
 * ZIP-only + size limits via Multer, and stage the file under a fresh
 * deployment directory. Business metadata lives in upload.service.ts.
 */
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import multer, { MulterError } from 'multer';
import { env } from '../config/env';
import { currentUserContext } from '../identity/current-user.context';
import { deploymentLog } from '../services/deployment-log.service';

/** Augments Express Request with the deployment id assigned for this upload. */
export type UploadRequest = Request & {
  deploymentId?: string;
};

const ALLOWED_ZIP_MIME_TYPES = new Set([
  'application/zip',
  'application/x-zip-compressed',
  'application/octet-stream',
]);

/**
 * Assigns a UUID deploymentId before Multer runs so storage paths never
 * depend on the client-supplied filename.
 */
export function assignDeploymentId(
  req: UploadRequest,
  _res: Response,
  next: NextFunction,
): void {
  req.deploymentId = randomUUID();
  next();
}

/**
 * Rejects non-ZIP payloads early. Extension is authoritative; MIME is a
 * secondary signal because browsers often send application/octet-stream.
 */
function zipFileFilter(
  _req: Request,
  file: Express.Multer.File,
  cb: multer.FileFilterCallback,
): void {
  const extension = path.extname(file.originalname).toLowerCase();
  const isZipExtension = extension === '.zip';
  const isZipMime = ALLOWED_ZIP_MIME_TYPES.has(file.mimetype);

  if (isZipExtension && isZipMime) {
    cb(null, true);
    return;
  }

  cb(
    new Error(
      'Only ZIP files are allowed. Upload a .zip under the "project" field.',
    ),
  );
}

const storage = multer.diskStorage({
  destination: (req, _file, cb) => {
    const uploadReq = req as UploadRequest;
    const deploymentId = uploadReq.deploymentId;

    if (!deploymentId) {
      cb(new Error('Missing deploymentId before storage.'), '');
      return;
    }

    const destination = path.join(env.uploadsDir, deploymentId);

    fs.mkdir(destination, { recursive: true }, (err) => {
      if (err) {
        cb(err, '');
        return;
      }

      deploymentLog.write({
        deploymentId,
        source: 'UPLOAD',
        level: 'INFO',
        message: `Created deployment workspace at ${destination}.`,
      });
      cb(null, destination);
    });
  },

  // Never trust the client filename — always persist as project.zip.
  filename: (_req, _file, cb) => {
    cb(null, 'project.zip');
  },
});

const uploader = multer({
  storage,
  limits: {
    fileSize: env.maxUploadBytes,
    files: 1,
  },
  fileFilter: zipFileFilter,
});

/**
 * Multer handler for field `project`. Wrapped so Multer errors become JSON
 * 400 responses instead of unhandled Express failures.
 *
 * The authenticated user is captured before Multer starts and explicitly
 * restored before calling next(), ensuring the request-scoped
 * AsyncLocalStorage context is available to the upload controller.
 */
export function uploadProjectMiddleware(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  const currentUser = currentUserContext.tryGetCurrentUser();

  const deploymentId = (req as UploadRequest).deploymentId;

  if (deploymentId) {
    deploymentLog.write({
      deploymentId,
      source: 'UPLOAD',
      level: 'INFO',
      message: 'Upload request received.',
    });
  }

  uploader.single('project')(req, res, (err: unknown) => {
    if (!err) {
      if (currentUser) {
        currentUserContext.run(currentUser, () => {
          next();
        });
      } else {
        next();
      }
      return;
    }

    if (err instanceof MulterError) {
      writeUploadError(deploymentId, err.message);

      if (err.code === 'LIMIT_FILE_SIZE') {
        res.status(413).json({
          success: false,
          code: 'UPLOAD_SIZE_LIMIT_EXCEEDED',
          error: 'Upload exceeds your plan limit',
          limitBytes: env.maxUploadBytes,
          attemptedBytes: env.maxUploadBytes + 1,
        });
        return;
      }

      res.status(400).json({
        success: false,
        error: err.message,
      });
      return;
    }

    if (err instanceof Error) {
      writeUploadError(deploymentId, err.message);
      res.status(400).json({
        success: false,
        error: err.message,
      });
      return;
    }

    writeUploadError(deploymentId, 'Upload failed.');
    res.status(400).json({
      success: false,
      error: 'Upload failed.',
    });
  });
}

function writeUploadError(
  deploymentId: string | undefined,
  message: string,
): void {
  if (deploymentId) {
    deploymentLog.write({
      deploymentId,
      source: 'UPLOAD',
      level: 'ERROR',
      message,
    });
  }
}