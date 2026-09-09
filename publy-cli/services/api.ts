/**
 * Publy REST API client.
 *
 * Commands depend on this typed boundary rather than constructing HTTP
 * requests themselves. The base URL is configurable with PUBLY_API_URL.
 */
import fs from 'node:fs';
import axios, { AxiosError, type AxiosInstance } from 'axios';
import FormData from 'form-data';
import { getConfig } from './config.js';
import { readStoredToken } from './credentials.js';

export type DeploymentStatus =
  | 'UPLOADED'
  | 'ANALYZED'
  | 'PLANNED'
  | 'BUILDING'
  | 'RUNNING'
  | 'STOPPED'
  | 'FAILED'
  | 'DELETED';

export type Deployment = {
  deploymentId: string;
  projectId?: string | null;
  deploymentNumber?: number | null;
  applicationName?: string | null;
  status: DeploymentStatus;
  framework: string | null;
  runtime: string | null;
  imageName: string | null;
  imageId: string | null;
  containerId: string | null;
  containerName: string | null;
  hostPort: number | null;
  url: string | null;
  /** Canonical /p/<slug> URL from the API. Prefer this over local construction. */
  publicUrl?: string | null;
  failure?: {
    code: string;
    stage: string;
    title: string;
    explanation: string;
    hint: string;
  } | null;
  queued?: boolean;
  startedAt: string | null;
  completedAt: string | null;
  updatedAt: string;
};

export type DeploymentLogEntry = {
  id: string;
  timestamp: string;
  source: string;
  level: string;
  message: string;
};

export type UploadResponse = {
  success: true;
  deploymentId: string;
  applicationName?: string;
  analysis: {
    framework: string;
    language: string;
    runtime: string;
    packageManager: string;
    confidence: string;
  };
};

export class PublyApi {
  private readonly client: AxiosInstance;

  constructor(baseUrl = getConfig().apiUrl) {
    this.client = axios.create({
      baseURL: baseUrl,
      timeout: 0,
      maxBodyLength: Infinity,
      maxContentLength: Infinity,
    });
    this.client.interceptors.request.use((config) => {
      const token = readStoredToken();
      if (token) {
        config.headers.Authorization = `Bearer ${token}`;
      }
      return config;
    });
  }

  async signUp(input: {
    name: string;
    email: string;
    password: string;
  }): Promise<{ user: { id: string; email: string; name: string }; token: string }> {
    const response = await this.client.post<{
      success: true;
      user: { id: string; email: string; name: string };
      token: string;
    }>('/auth/signup', input);
    return response.data;
  }

  async login(
    email: string,
    password: string,
  ): Promise<{ user: { id: string; email: string; name: string }; token: string }> {
    const response = await this.client.post<{
      success: true;
      user: { id: string; email: string; name: string };
      token: string;
    }>('/auth/login', { email, password });
    return response.data;
  }

  async logout(): Promise<void> {
    await this.client.post('/auth/logout');
  }

  async me(): Promise<{ id: string; email: string; name: string; role: string }> {
    const response = await this.client.get<{
      success: true;
      user: { id: string; email: string; name: string; role: string };
    }>('/auth/me');
    return response.data.user;
  }

  async uploadProject(
    zipPath: string,
    applicationName?: string,
  ): Promise<UploadResponse> {
    const form = new FormData();

    // Text fields must precede the file so Multer exposes them in req.body.
    if (applicationName) {
      form.append('applicationName', applicationName);
    }

    form.append('project', fs.createReadStream(zipPath), {
      filename: 'project.zip',
      contentType: 'application/zip',
    });

    const response = await this.client.post<UploadResponse>('/upload', form, {
      headers: form.getHeaders(),
    });
    return response.data;
  }

  async startDeployment(deploymentId: string): Promise<void> {
    await this.client.post(`/deploy/${encodeURIComponent(deploymentId)}/run`);
  }

  async getDeployment(deploymentId: string): Promise<Deployment> {
    const response = await this.client.get<{
      success: true;
      deployment: Deployment;
    }>(`/deploy/${encodeURIComponent(deploymentId)}`);
    return response.data.deployment;
  }

  async getDeploymentLogs(deploymentId: string): Promise<DeploymentLogEntry[]> {
    const response = await this.client.get<
      DeploymentLogEntry[] | { logs?: DeploymentLogEntry[] }
    >(`/deploy/${encodeURIComponent(deploymentId)}/logs`);
    return Array.isArray(response.data)
      ? response.data
      : response.data.logs ?? [];
  }

  async getDeploymentActivity(
    deploymentId: string,
  ): Promise<Array<{ stage: string; message: string }>> {
    const response = await this.client.get<{
      activities?: Array<{ stage: string; message: string }>;
    }>(`/deploy/${encodeURIComponent(deploymentId)}/activity`);
    return response.data.activities ?? [];
  }

  async listDeployments(): Promise<Deployment[]> {
    const response = await this.client.get<{
      success: true;
      deployments: Deployment[];
    }>('/deployments');
    return response.data.deployments;
  }

  async stopDeployment(deploymentId: string): Promise<Deployment> {
    const response = await this.client.post<{
      success: true;
      deployment: Deployment;
    }>(`/deploy/${encodeURIComponent(deploymentId)}/stop`);
    return response.data.deployment;
  }

  async restartDeployment(deploymentId: string): Promise<Deployment> {
    const response = await this.client.post<{
      success: true;
      deployment: Deployment;
    }>(`/deploy/${encodeURIComponent(deploymentId)}/restart`);
    return response.data.deployment;
  }

  async deleteDeployment(deploymentId: string): Promise<void> {
    await this.client.delete(`/deploy/${encodeURIComponent(deploymentId)}`);
  }
}

export const publyApi = new PublyApi();

export function getApiErrorMessage(error: unknown): string {
  if (error instanceof AxiosError) {
    const responseData = error.response?.data as
      | {
          error?: string;
          failedStage?: string;
          code?: string;
          failure?: {
            explanation?: string;
            hint?: string;
            title?: string;
          };
          limit?: number;
          current?: number;
          limitBytes?: number;
          currentUsageBytes?: number;
          attemptedBytes?: number;
        }
      | undefined;

    const quotaMessage = formatQuotaError(responseData);
    if (quotaMessage) {
      return quotaMessage;
    }

    if (responseData?.failure?.explanation) {
      return [responseData.failure.explanation, responseData.failure.hint]
        .filter(Boolean)
        .join('\n\n');
    }

    if (responseData?.error) {
      return responseData.error;
    }

    if (error.response?.status === 401) {
      return 'Authentication required. Run `publy login` first.';
    }

    if (error.code === 'ECONNREFUSED') {
      return `Could not connect to Publy at ${getConfig().apiUrl}.`;
    }

    return error.message;
  }

  return error instanceof Error ? error.message : 'Unexpected CLI error.';
}

function formatQuotaError(
  data:
    | {
        code?: string;
        limit?: number;
        current?: number;
        limitBytes?: number;
        currentUsageBytes?: number;
        attemptedBytes?: number;
      }
    | undefined,
): string | undefined {
  if (!data?.code) {
    return undefined;
  }

  if (data.code === 'PROJECT_LIMIT_EXCEEDED') {
    return [
      'Project limit reached.',
      '',
      `Your current plan allows ${data.limit ?? 0} projects.`,
      `You currently have ${data.current ?? 0}.`,
      '',
      'Your current plan limit has been reached.',
    ].join('\n');
  }

  if (data.code === 'STORAGE_LIMIT_EXCEEDED') {
    return [
      'Storage limit reached.',
      '',
      `Plan storage: ${formatBytes(data.limitBytes ?? 0)}.`,
      `Current usage: ${formatBytes(data.currentUsageBytes ?? 0)}.`,
      `This upload: ${formatBytes(data.attemptedBytes ?? 0)}.`,
      '',
      'Your current plan limit has been reached.',
    ].join('\n');
  }

  if (data.code === 'UPLOAD_SIZE_LIMIT_EXCEEDED') {
    return [
      'Upload exceeds your plan limit.',
      '',
      `Maximum upload: ${formatBytes(data.limitBytes ?? 0)}.`,
      `This file: ${formatBytes(data.attemptedBytes ?? 0)}.`,
      '',
      'Your current plan limit has been reached.',
    ].join('\n');
  }

  return undefined;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  const units = ['KB', 'MB', 'GB'];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value >= 10 ? value.toFixed(0) : value.toFixed(1)} ${units[unit]}`;
}
