/** Response from POST /upload — same contract the CLI consumes. */
export interface UploadAnalysis {
  framework: string;
  language: string;
  runtime: string;
  packageManager: string;
  buildCommand: string | null;
  startCommand: string | null;
  port: number | null;
  confidence: string;
}

export interface UploadPlan {
  runtime: string;
  baseImage: string;
  workingDirectory: string;
  installCommand: string;
  buildCommand: string | null;
  startCommand: string;
  exposedPort: number;
  outputDirectory: string | null;
  healthCheck: string;
  environment: Record<string, string>;
  confidence: string;
  packageManager?: string;
  packageManagerVersion?: string | null;
  packageManagerProvisioning?: string;
}

export interface UploadResponse {
  success: true;
  deploymentId: string;
  applicationName: string;
  projectId: string;
  deploymentNumber: number;
  message: string;
  analysis: UploadAnalysis;
  plan: UploadPlan;
}

/** Backend max upload size — keep in sync with env.maxUploadBytes. */
export const MAX_UPLOAD_BYTES = 250 * 1024 * 1024;
