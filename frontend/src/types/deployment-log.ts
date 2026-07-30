export type DeploymentLogSource =
  | "SYSTEM"
  | "UPLOAD"
  | "ANALYZER"
  | "PLANNER"
  | "DOCKER"
  | "CONTAINER"
  | "APPLICATION";

export type DeploymentLogLevel =
  | "INFO"
  | "SUCCESS"
  | "WARNING"
  | "ERROR";

export interface DeploymentLog {
  id: string;
  deploymentId: string;
  timestamp: string;
  source: DeploymentLogSource;
  level: DeploymentLogLevel;
  message: string;
}
