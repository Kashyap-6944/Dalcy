/**
 * Ownership checks for ordinary user APIs.
 * Do not add admin bypasses here — admin reads use /admin routes.
 */
import { currentUserContext } from './current-user.context';
import {
  deploymentRegistry,
  type DeploymentRegistryRecord,
} from '../services/deployment-registry.service';
import { projectRegistry } from '../services/project-registry.service';

/**
 * Deployment is visible only when its project belongs to the current user.
 * A guessed UUID is not authorization.
 */
export function getOwnedDeployment(
  deploymentId: string,
): DeploymentRegistryRecord | undefined {
  const user = currentUserContext.getCurrentUser();
  const deployment = deploymentRegistry.get(deploymentId);
  if (!deployment?.projectId) {
    return undefined;
  }

  const project = projectRegistry.getForUser(deployment.projectId, user.id);
  return project ? deployment : undefined;
}

export function listOwnedProjectIds(): Set<string> {
  const user = currentUserContext.getCurrentUser();
  return new Set(
    projectRegistry.listForUser(user.id).map((project) => project.projectId),
  );
}
