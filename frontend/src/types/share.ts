import type { Deployment } from "@/types/deployment";
import type { Project } from "@/types/project";

export interface ShareResolveResponse {
  success: true;
  project: Project;
  deployment: Deployment | null;
  targetUrl: string | null;
  published: boolean;
}
