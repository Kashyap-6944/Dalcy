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
    const response = await this.client.get<DeploymentLogEntry[]>(
      `/deploy/${encodeURIComponent(deploymentId)}/logs`,
    );
    return response.data;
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
      | { error?: string; failedStage?: string }
      | undefined;

    if (responseData?.error) {
      return responseData.failedStage
        ? `${responseData.failedStage}: ${responseData.error}`
        : responseData.error;
    }

    if (error.code === 'ECONNREFUSED') {
      return `Could not connect to Publy at ${getConfig().apiUrl}.`;
    }

    return error.message;
  }

  return error instanceof Error ? error.message : 'Unexpected CLI error.';
}
