import { AdminProjectDetail } from "@/components/admin/AdminProjectDetail";

export default async function AdminProjectPage({
  params,
}: {
  params: Promise<{ projectId: string }>;
}) {
  const { projectId } = await params;
  return <AdminProjectDetail projectId={projectId} />;
}
