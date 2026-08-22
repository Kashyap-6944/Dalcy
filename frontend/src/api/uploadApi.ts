import { deploymentClient, getApiErrorMessage } from "@/api/deploymentApi";
import type { UploadResponse } from "@/types/upload";

/**
 * Upload a project ZIP through the same POST /upload endpoint the CLI uses.
 * Field name must be `project`; optional `applicationName` precedes the file.
 */
export async function uploadProject(
  file: File,
  applicationName?: string,
): Promise<UploadResponse> {
  const form = new FormData();

  if (applicationName) {
    form.append("applicationName", applicationName);
  }

  form.append("project", file, file.name || "project.zip");

  const { data } = await deploymentClient.post<UploadResponse>(
    "/upload",
    form,
    {
      // Axios sets multipart Content-Type + boundary for browser FormData.
      timeout: 0,
      maxBodyLength: Infinity,
      maxContentLength: Infinity,
    },
  );

  return data;
}

export { getApiErrorMessage };
