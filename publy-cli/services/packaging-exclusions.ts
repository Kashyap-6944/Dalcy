/**
 * CLI adapter for the shared Publy artifact exclusion policy.
 *
 * Implementation lives in the backend deployment pipeline so CLI packaging,
 * ZIP/API uploads, and Docker build contexts cannot drift.
 */
export {
  collectContextualIgnorePaths,
  formatByteSize,
  isSecretEnvFile,
  planProjectPackaging,
  renderDockerignore,
  sanitizeProjectTree,
  shouldExcludeDirectory,
  shouldExcludeFile,
  writeDeploymentDockerignore,
  STATIC_DOCKERIGNORE_PATTERNS,
} from '../../backend/src/services/packaging-exclusions.service.ts';

export type {
  PackagingPlan,
  SanitizationResult,
} from '../../backend/src/services/packaging-exclusions.service.ts';
