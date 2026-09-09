"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCurrentUser, useLogout } from "@/hooks/useAuth";
import { isAdminUser } from "@/lib/admin";

export function UserMenu() {
  const router = useRouter();
  const userQuery = useCurrentUser();
  const logout = useLogout();
  const user = userQuery.data;

  if (!user) {
    return null;
  }

  return (
    <div className="flex items-center gap-3">
      {isAdminUser(user) ? (
        <Link
          href="/admin"
          className="inline-flex h-10 items-center justify-center rounded-lg border border-white/[0.1] px-4 text-sm font-medium text-zinc-300 hover:bg-white/[0.05]"
        >
          Admin
        </Link>
      ) : null}
      <div className="hidden text-right sm:block">
        <div className="text-sm font-medium text-zinc-200">{user.name}</div>
        <div className="text-xs text-zinc-500">{user.email}</div>
      </div>
      <button
        type="button"
        onClick={() => {
          logout.mutate(undefined, {
            onSuccess: () => router.replace("/login"),
          });
        }}
        disabled={logout.isPending}
        className="inline-flex h-10 items-center justify-center rounded-lg border border-white/[0.1] bg-white/[0.04] px-4 text-sm font-medium text-zinc-300 transition-colors hover:border-white/[0.16] hover:bg-white/[0.07] disabled:opacity-50"
      >
        {logout.isPending ? "…" : "Log out"}
      </button>
    </div>
  );
}
