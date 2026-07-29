/**
 * Upload controller.
 *
 * Responsibility: thin HTTP adapter — translate Express request/response into
 * upload.service calls. No storage or extraction logic lives here.
 */
import type { Response } from 'express';
import type { UploadRequest } from '../middleware/upload.middleware';
import { ExtractorServiceError } from '../services/extractor.service';
import { storeUploadedProject, UploadServiceError } from '../services/upload.service';

/**
 * POST /upload
 * Accepts a ZIP, stores it, extracts into project/, returns deploymentId.
 */
export async function uploadProject(req: UploadRequest, res: Response): Promise<void> {
  try {
    const deploymentId = req.deploymentId;
    const file = req.file;

    if (!deploymentId) {
      res.status(400).json({
        success: false,
        error: 'Missing deployment id for this upload.',
      });
      return;
    }

    if (!file) {
      res.status(400).json({
        success: false,
        error: 'No ZIP file provided. Send multipart field "project" with a .zip file.',
      });
      return;
    }

    const result = await storeUploadedProject({ deploymentId, file });

    res.status(201).json({
      success: true,
      deploymentId: result.deploymentId,
      message: 'Project uploaded and extracted successfully.',
      analysis: result.analysis,
      plan: result.plan,
    });
  } catch (error) {
    if (error instanceof UploadServiceError || error instanceof ExtractorServiceError) {
      res.status(error.statusCode).json({
        success: false,
        error: error.message,
      });
      return;
    }

    console.error('Upload failed unexpectedly', error);

    res.status(500).json({
      success: false,
      error: 'Failed to store uploaded project.',
    });
  }
}
