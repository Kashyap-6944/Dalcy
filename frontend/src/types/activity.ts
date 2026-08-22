export type ActivityLevel = "INFO" | "SUCCESS" | "WARNING" | "ERROR";

export interface DeploymentActivity {
  id: string;
  deploymentId: string;
  timestamp: string;
  stage: string;
  level: ActivityLevel;
  message: string;
  metadata: Record<string, unknown>;
}

export interface DeploymentActivityResponse {
  success: true;
  activities: DeploymentActivity[];
}
