"use client";

import { useState } from "react";
import Link from "next/link";
import { formatBytes } from "@/api/accountApi";
import { useAdminUsers } from "@/hooks/useAdmin";
import { useCurrentUser } from "@/hooks/useAuth";
import { isAdminUser } from "@/lib/admin";
import { AdminPager, AdminSearch, AdminTable, formatWhen } from "./AdminTable";

export function AdminUsers() {
  const userQuery = useCurrentUser();
  const allowed = isAdminUser(userQuery.data);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const query = useAdminUsers({ page, pageSize: 25, q: search || undefined }, allowed);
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
          placeholder="Search email"
        />
      </div>
      <AdminTable
        columns={["User", "Plan", "Projects", "Storage", "Role", "Created"]}
        loading={query.isPending}
        empty={items.length === 0}
      >
        {items.map((item) => (
          <tr key={item.id} className="hover:bg-white/[0.03]">
            <td className="px-4 py-3">
              <Link href={`/admin/users/${item.id}`} className="text-zinc-100 hover:underline">
                {item.name}
              </Link>
              <div className="text-xs text-zinc-500">{item.email}</div>
            </td>
            <td className="px-4 py-3">{item.plan.displayName}</td>
            <td className="px-4 py-3 font-mono">{item.projectCount}</td>
            <td className="px-4 py-3 font-mono">{formatBytes(item.storageBytes)}</td>
            <td className="px-4 py-3">{item.role}</td>
            <td className="px-4 py-3 text-zinc-500">{formatWhen(item.createdAt)}</td>
          </tr>
        ))}
      </AdminTable>
      {pagination ? <AdminPager pagination={pagination} onPage={setPage} /> : null}
    </div>
  );
}
