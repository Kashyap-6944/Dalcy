"use client";

import { useState } from "react";
import Link from "next/link";
import { getApiErrorMessage } from "@/api/deploymentApi";
import {
  useAdminUpgradeRequests,
  useApproveUpgradeRequest,
  useRejectUpgradeRequest,
} from "@/hooks/useAdmin";
import { useCurrentUser } from "@/hooks/useAuth";
import { isAdminUser } from "@/lib/admin";
import { AdminConfirm } from "./AdminConfirm";
import { AdminPager, AdminTable, formatWhen } from "./AdminTable";

export function AdminUpgradeRequests() {
  const userQuery = useCurrentUser();
  const allowed = isAdminUser(userQuery.data);
  const [page, setPage] = useState(1);
  const approve = useApproveUpgradeRequest();
  const reject = useRejectUpgradeRequest();
  const [confirm, setConfirm] = useState<{
    id: string;
    action: "approve" | "reject";
    user: string;
    plan: string;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const query = useAdminUpgradeRequests({ page, pageSize: 25 }, allowed);
  const items = query.data?.items ?? [];
  const pagination = query.data?.pagination;

  return (
    <div>
      {error ? <p className="mb-4 text-sm text-red-300">{error}</p> : null}
      <AdminTable
        columns={["User", "Current plan", "Requested plan", "Status", "Requested", "Actions"]}
        loading={query.isPending}
        empty={items.length === 0}
      >
        {items.map((item) => (
          <tr key={item.id} className="hover:bg-white/[0.03]">
            <td className="px-4 py-3">
              <Link
                href={`/admin/users/${item.user.id}`}
                className="text-zinc-100 hover:underline"
              >
                {item.user.name}
              </Link>
              <div className="text-xs text-zinc-500">{item.user.email}</div>
            </td>
            <td className="px-4 py-3">{item.currentPlan.displayName}</td>
            <td className="px-4 py-3">{item.requestedPlan.displayName}</td>
            <td className="px-4 py-3">{item.status}</td>
            <td className="px-4 py-3 text-zinc-500">{formatWhen(item.createdAt)}</td>
            <td className="px-4 py-3">
              {item.status === "PENDING" ? (
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setConfirm({
                        id: item.id,
                        action: "approve",
                        user: item.user.email,
                        plan: item.requestedPlan.displayName,
                      })
                    }
                    className="rounded-lg bg-white px-3 py-1.5 text-xs font-medium text-zinc-950"
                  >
                    Approve
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setConfirm({
                        id: item.id,
                        action: "reject",
                        user: item.user.email,
                        plan: item.requestedPlan.displayName,
                      })
                    }
                    className="rounded-lg border border-white/[0.1] px-3 py-1.5 text-xs text-zinc-300"
                  >
                    Reject
                  </button>
                </div>
              ) : (
                "—"
              )}
            </td>
          </tr>
        ))}
      </AdminTable>
      {pagination ? <AdminPager pagination={pagination} onPage={setPage} /> : null}
      {confirm ? (
        <AdminConfirm
          title={
            confirm.action === "approve"
              ? "Approve this upgrade request?"
              : "Reject this upgrade request?"
          }
          body={
            confirm.action === "approve"
              ? `Move ${confirm.user} to ${confirm.plan}? QuotaService will apply the new limits on future publishes.`
              : `Decline the request from ${confirm.user}. Their plan will not change.`
          }
          confirmLabel={confirm.action === "approve" ? "Approve" : "Reject"}
          pending={approve.isPending || reject.isPending}
          onClose={() => setConfirm(null)}
          onConfirm={() => {
            setError(null);
            const mutation = confirm.action === "approve" ? approve : reject;
            mutation.mutate(confirm.id, {
              onSuccess: () => setConfirm(null),
              onError: (err) => setError(getApiErrorMessage(err)),
            });
          }}
        />
      ) : null}
    </div>
  );
}
