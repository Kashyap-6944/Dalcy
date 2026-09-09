"use client";

import { useCallback, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import axios from "axios";
import { getApiErrorMessage } from "@/api/deploymentApi";
import { uploadProject } from "@/api/uploadApi";
import { humanizeDeploymentError } from "@/lib/progress-stages";
import type { DeploymentFailureInfo } from "@/types/deployment";
import { MAX_UPLOAD_BYTES } from "@/types/upload";

export type MagicDeployPhase =
  | "idle"
  | "uploading"
  | "deploying"
  | "complete"
  | "failed";

export interface MagicDeployState {
  phase: MagicDeployPhase;
  fileName: string | null;
  deploymentId: string | null;
  projectId: string | null;
  applicationName: string | null;
  error: string | null;
  failure: DeploymentFailureInfo | null;
}

const initialState: MagicDeployState = {
  phase: "idle",
  fileName: null,
  deploymentId: null,
  projectId: null,
  applicationName: null,
  error: null,
  failure: null,
};

function assertZipFile(file: File): void {
  const name = file.name.toLowerCase();
  const isZip =
    name.endsWith(".zip") ||
    file.type === "application/zip" ||
    file.type === "application/x-zip-compressed" ||
    file.type === "application/octet-stream";

  if (!isZip || !name.endsWith(".zip")) {
    throw new Error("Only ZIP files are supported. Compress your project and try again.");
  }

  if (file.size > MAX_UPLOAD_BYTES) {
    throw new Error("File too large. Maximum upload size is 250MB.");
  }

  if (file.size === 0) {
    throw new Error("That ZIP file is empty.");
  }
}

/**
 * Browser Magic Upload orchestrator.
 * Reuses CLI sequence: POST /upload → POST /deploy/:id/run → poll on progress page.
 */
export function useMagicDeploy() {
  const router = useRouter();
  const [state, setState] = useState<MagicDeployState>(initialState);
  const inFlight = useRef(false);

  const reset = useCallback(() => {
    inFlight.current = false;
    setState(initialState);
  }, []);

  const publish = useCallback(
    async (file: File, applicationName?: string) => {
      if (inFlight.current) return;
      inFlight.current = true;

      setState({
        phase: "uploading",
        fileName: file.name,
        deploymentId: null,
        projectId: null,
        applicationName: applicationName ?? null,
        error: null,
        failure: null,
      });

      try {
        assertZipFile(file);

        const uploaded = await uploadProject(file, applicationName);

        setState((current) => ({
          ...current,
          phase: "deploying",
          deploymentId: uploaded.deploymentId,
          projectId: uploaded.projectId,
          applicationName: uploaded.applicationName,
        }));

        // Progress page starts the orchestrator and polls the same APIs as the dashboard.
        router.push(`/deploy/${encodeURIComponent(uploaded.deploymentId)}`);
      } catch (error) {
        if (axios.isAxiosError(error) && error.response?.status === 401) {
          router.push("/login?next=/");
          return;
        }
        inFlight.current = false;
        const failure = axios.isAxiosError(error)
          ? (error.response?.data as { failure?: DeploymentFailureInfo } | undefined)
              ?.failure ?? null
          : null;
        setState((current) => ({
          ...current,
          phase: "failed",
          error: humanizeDeploymentError(getApiErrorMessage(error)),
          failure,
        }));
      }
    },
    [router],
  );

  return { ...state, publish, reset };
}
