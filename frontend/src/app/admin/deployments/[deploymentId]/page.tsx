import { AdminDeploymentDetail } from "@/components/admin/AdminDeploymentDetail";

export default async function AdminDeploymentPage({
  params,
}: {
  params: Promise<{ deploymentId: string }>;
}) {
  const { deploymentId } = await params;
  return <AdminDeploymentDetail deploymentId={deploymentId} />;
}
