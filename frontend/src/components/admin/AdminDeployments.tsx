"use client";

import { useState } from "react";
import Link from "next/link";
import { DeploymentStatusBadge } from "@/components/dashboard/DeploymentStatusBadge";
import { useAdminDeployments, useAdminFailures } from "@/hooks/useAdmin";
import { useCurrentUser } from "@/hooks/useAuth";
import { isAdminUser } from "@/lib/admin";
import { AdminPager, AdminSearch, AdminTable, formatWhen } from "./AdminTable";

export function AdminDeployments({ failuresOnly = false }: { failuresOnly?: boolean }) {
  const userQuery = useCurrentUser();
  const allowed = isAdminUser(userQuery.data);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const params = { page, pageSize: 25, q: search || undefined };
  const allQuery = useAdminDeployments(params, allowed && !failuresOnly);
  const failQuery = useAdminFailures(params, allowed && failuresOnly);
  const query = failuresOnly ? failQuery : allQuery;
  const items = query.data?.items ?? [];
  const pagination = query.data?.pagination;

  return (
    <div>
      <div className="mb-4">
        <AdminSearch
          value={search}
          onChange={(value) => {
            setSearch(value);
            setPage(1);
          }}
          placeholder="Search deployment ID or project"
        />
      </div>
      <AdminTable
        columns={["Deployment", "Project", "Owner", "Status", "Created", "Failure"]}
        loading={query.isPending}
        empty={items.length === 0}
      >
        {items.map((item) => (
          <tr key={item.id} className="hover:bg-white/[0.03]">
            <td className="px-4 py-3">
              <Link
                href={`/admin/deployments/${item.id}`}
                className="font-mono text-zinc-100 hover:underline"
              >
                {item.id.slice(0, 8)}
              </Link>
              <div className="text-xs text-zinc-500">
                #{item.deploymentNumber ?? "—"}
              </div>
            </td>
            <td className="px-4 py-3">{item.applicationName ?? "—"}</td>
            <td className="px-4 py-3">
              {item.owner ? (
                <>
                  <div>{item.owner.name}</div>
                  <div className="text-xs text-zinc-500">{item.owner.email}</div>
                </>
              ) : (
                "—"
              )}
            </td>
            <td className="px-4 py-3">
              <DeploymentStatusBadge status={item.status} />
            </td>
            <td className="px-4 py-3 text-zinc-500">{formatWhen(item.createdAt)}</td>
            <td className="px-4 py-3 text-red-300">
              {item.status === "FAILED"
                ? item.failureStage ?? item.failureSummary ?? "Failed"
                : "—"}
            </td>
          </tr>
        ))}
      </AdminTable>
      {pagination ? <AdminPager pagination={pagination} onPage={setPage} /> : null}
    </div>
  );
}
