/**
 * Public share resolution (metadata only — no deploy orchestration).
 *
 * Share links belong to Projects. `targetUrl` is the canonical Publy public
 * URL (`/p/<slug>`). The frontend Share Page reads this payload; Open Application
 * then proxies through the Next.js edge to the RUNNING container.
 */
import {
  deploymentRegistry,
  type DeploymentRegistryRecord,
} from './deployment-registry.service';
import {
  projectRegistry,
  type ProjectView,
} from './project-registry.service';

export type ShareResolveResult = {
  project: ProjectView;
  deployment: DeploymentRegistryRecord | null;
  /** Canonical public URL through Publy (`/p/<slug>`). Null when not RUNNING. */
  targetUrl: string | null;
  /** True once a deployment has succeeded for this project. */
  published: boolean;
};

export class ShareService {
  resolve(shareSlug: string): ShareResolveResult | null {
    const project = projectRegistry.getByShareSlug(shareSlug);

    if (!project) {
      return null;
    }

    const deploymentId = project.latestSuccessfulDeploymentId;
    const deployment = deploymentId
      ? deploymentRegistry.get(deploymentId) ?? null
      : null;

    const running =
      deployment?.status === 'RUNNING' && Boolean(deployment.hostPort);

    return {
      project,
      deployment,
      // Public edge URL — browser never sees hostPort.
      targetUrl: running ? project.publicUrl : null,
      published: Boolean(deployment),
    };
  }
}

export const shareService = new ShareService();
