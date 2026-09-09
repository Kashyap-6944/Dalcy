"use client";

import { useState } from "react";
import { useAdminAuditLogs } from "@/hooks/useAdmin";
import { useCurrentUser } from "@/hooks/useAuth";
import { isAdminUser } from "@/lib/admin";
import { AdminPager, AdminTable, formatWhen } from "./AdminTable";

export function AdminAuditLogs() {
  const userQuery = useCurrentUser();
  const allowed = isAdminUser(userQuery.data);
  const [page, setPage] = useState(1);
  const query = useAdminAuditLogs({ page, pageSize: 25 }, allowed);
  const items = query.data?.items ?? [];
  const pagination = query.data?.pagination;

  return (
    <div>
      <AdminTable
        columns={["Time", "Admin", "Action", "Target", "Summary"]}
        loading={query.isPending}
        empty={items.length === 0}
      >
        {items.map((item) => (
          <tr key={item.id} className="hover:bg-white/[0.03]">
            <td className="px-4 py-3 text-zinc-500">{formatWhen(item.createdAt)}</td>
            <td className="px-4 py-3">{item.admin.email}</td>
            <td className="px-4 py-3 font-mono text-xs">{item.action}</td>
            <td className="px-4 py-3 font-mono text-xs">
              {item.targetType} {item.targetId.slice(0, 8)}
            </td>
            <td className="px-4 py-3 text-zinc-400">
              {summarize(item.beforeState, item.afterState)}
            </td>
          </tr>
        ))}
      </AdminTable>
      {pagination ? <AdminPager pagination={pagination} onPage={setPage} /> : null}
    </div>
  );
}

function summarize(
  before: Record<string, unknown> | null,
  after: Record<string, unknown> | null,
): string {
  const beforePlan = before?.plan ?? before?.status;
  const afterPlan = after?.plan ?? after?.status;
  if (beforePlan || afterPlan) {
    return `${String(beforePlan ?? "—")} → ${String(afterPlan ?? "—")}`;
  }
  return "—";
}
