/**
 * Read-only platform observation. Write actions live in admin-actions.service.
 */
import { usageService } from '../plans/usage.service';
import type { DeploymentStatus } from '../services/deployment-registry.service';
import { adminRepository } from './admin.repository';
import type {
  AdminDeploymentDetail,
  AdminDeploymentListItem,
  AdminDeploymentListQuery,
  AdminListQuery,
  AdminOverview,
  AdminProjectDetail,
  AdminProjectListItem,
  AdminUserDetail,
  AdminUserListItem,
  Paginated,
} from './admin.types';

export class AdminService {
  async getOverview(): Promise<AdminOverview> {
    return adminRepository.getOverview();
  }

  async listUsers(
    query: AdminListQuery,
  ): Promise<Paginated<AdminUserListItem>> {
    return adminRepository.listUsers(query);
  }

  async getUser(userId: string): Promise<AdminUserDetail | undefined> {
    const user = await adminRepository.getUserIdentity(userId);
    if (!user) {
      return undefined;
    }

    const [account, projects, deployments] = await Promise.all([
      usageService.getAccountUsage(userId),
      adminRepository.listUserProjects(userId),
      adminRepository.getUserDeploymentSummary(userId),
    ]);

    return {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      status: user.status,
      createdAt: user.createdAt,
      plan: account.plan,
      usage: account.usage,
      limits: account.limits,
      remainingProjects: account.remainingProjects,
      remainingStorageBytes: account.remainingStorageBytes,
      projects,
      deployments,
    };
  }

  async listProjects(
    query: AdminListQuery,
  ): Promise<Paginated<AdminProjectListItem>> {
    return adminRepository.listProjects(query);
  }

  async getProject(projectId: string): Promise<AdminProjectDetail | undefined> {
    return adminRepository.getProjectDetail(projectId);
  }

  async listDeployments(
    query: AdminDeploymentListQuery,
  ): Promise<Paginated<AdminDeploymentListItem>> {
    return adminRepository.listDeployments(query);
  }

  async listFailures(
    query: AdminListQuery,
  ): Promise<Paginated<AdminDeploymentListItem>> {
    return adminRepository.listDeployments({
      ...query,
      status: 'FAILED' satisfies DeploymentStatus,
    });
  }

  async getDeployment(
    deploymentId: string,
  ): Promise<AdminDeploymentDetail | undefined> {
    return adminRepository.getDeploymentDetail(deploymentId);
  }
}

export const adminService = new AdminService();
