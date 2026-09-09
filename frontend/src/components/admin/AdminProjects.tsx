"use client";

import { useState } from "react";
import Link from "next/link";
import { DeploymentStatusBadge } from "@/components/dashboard/DeploymentStatusBadge";
import { useAdminProjects } from "@/hooks/useAdmin";
import { useCurrentUser } from "@/hooks/useAuth";
import { isAdminUser } from "@/lib/admin";
import { AdminPager, AdminSearch, AdminTable, formatWhen } from "./AdminTable";

export function AdminProjects() {
  const userQuery = useCurrentUser();
  const allowed = isAdminUser(userQuery.data);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const query = useAdminProjects(
    { page, pageSize: 25, q: search || undefined },
    allowed,
  );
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
          placeholder="Search application name"
        />
      </div>
      <AdminTable
        columns={[
          "Application",
          "Owner",
          "Latest deployment",
          "Status",
          "Deployments",
          "Public URL",
        ]}
        loading={query.isPending}
        empty={items.length === 0}
      >
        {items.map((item) => (
          <tr key={item.id} className="hover:bg-white/[0.03]">
            <td className="px-4 py-3">
              <Link href={`/admin/projects/${item.id}`} className="text-zinc-100 hover:underline">
                {item.name}
              </Link>
              <div className="text-xs text-zinc-500">{formatWhen(item.createdAt)}</div>
            </td>
            <td className="px-4 py-3">
              <div>{item.owner.name}</div>
              <div className="text-xs text-zinc-500">{item.owner.email}</div>
            </td>
            <td className="px-4 py-3 font-mono">
              {item.latestDeploymentNumber ?? "—"}
            </td>
            <td className="px-4 py-3">
              {item.latestStatus ? (
                <DeploymentStatusBadge status={item.latestStatus} />
              ) : (
                "—"
              )}
            </td>
            <td className="px-4 py-3 font-mono">{item.deploymentCount}</td>
            <td className="px-4 py-3">
              <a
                href={item.publicUrl}
                target="_blank"
                rel="noreferrer"
                className="text-[#8eb4ff] hover:underline"
              >
                /p/…
              </a>
            </td>
          </tr>
        ))}
      </AdminTable>
      {pagination ? <AdminPager pagination={pagination} onPage={setPage} /> : null}
    </div>
  );
}
