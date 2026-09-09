"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCurrentUser } from "@/hooks/useAuth";
import { isAdminUser } from "@/lib/admin";
import { UserMenu } from "@/components/dashboard/UserMenu";

const NAV = [
  { href: "/admin", label: "Overview", exact: true },
  { href: "/admin/users", label: "Users" },
  { href: "/admin/projects", label: "Projects" },
  { href: "/admin/deployments", label: "Deployments" },
  { href: "/admin/failures", label: "Failures" },
  { href: "/admin/upgrade-requests", label: "Upgrade requests" },
  { href: "/admin/audit-logs", label: "Audit log" },
];

export function AdminShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const userQuery = useCurrentUser();
  const user = userQuery.data;
  const allowed = isAdminUser(user);

  return (
    <div className="relative min-h-screen overflow-hidden">
      <div className="pointer-events-none absolute inset-0 bg-grid opacity-35" />
      <div className="pointer-events-none absolute inset-0 bg-glow opacity-60" />

      <div className="relative z-10 mx-auto max-w-[1440px] px-5 py-8 sm:px-8 lg:px-12">
        <header className="mb-8 flex flex-col justify-between gap-5 lg:flex-row lg:items-end">
          <div>
            <Link href="/dashboard" className="mb-3 flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-[#5b8def] to-[#3d6fd4] text-sm font-bold text-white">
                P
              </div>
              <span className="text-sm font-semibold text-zinc-300">
                Publy Admin
              </span>
            </Link>
            <h1 className="text-2xl font-semibold tracking-tight text-zinc-50 sm:text-3xl">
              Platform
            </h1>
            <p className="mt-2 text-sm text-zinc-500">
              Read-only observation plus the minimum write controls for beta.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Link
              href="/dashboard"
              className="inline-flex h-10 items-center justify-center rounded-lg border border-white/[0.1] px-4 text-sm font-medium text-zinc-300 hover:bg-white/[0.05]"
            >
              Dashboard
            </Link>
            <UserMenu />
          </div>
        </header>

        {userQuery.isPending ? (
          <p className="text-sm text-zinc-500">Checking access…</p>
        ) : !user ? (
          <ForbiddenCard
            title="Sign in required"
            body="Administrator access requires an authenticated session."
          />
        ) : !allowed ? (
          <ForbiddenCard
            title="Administrator access required"
            body="This area is only available to Publy administrators."
          />
        ) : (
          <>
            <nav className="mb-8 flex flex-wrap gap-2">
              {NAV.map((item) => {
                const current = pathname ?? "";
                const active = item.exact
                  ? current === item.href
                  : current === item.href ||
                    current.startsWith(`${item.href}/`);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`rounded-lg px-3 py-2 text-sm font-medium ${
                      active
                        ? "bg-white text-zinc-950"
                        : "border border-white/[0.08] text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-200"
                    }`}
                  >
                    {item.label}
                  </Link>
                );
              })}
            </nav>
            {children}
          </>
        )}
      </div>
    </div>
  );
}

function ForbiddenCard({ title, body }: { title: string; body: string }) {
  return (
    <div className="rounded-2xl border border-white/[0.08] bg-white/[0.03] px-6 py-10 text-center">
      <h2 className="text-lg font-semibold text-zinc-100">{title}</h2>
      <p className="mt-2 text-sm text-zinc-500">{body}</p>
      <Link
        href="/dashboard"
        className="mt-6 inline-flex h-10 items-center justify-center rounded-lg bg-white px-4 text-sm font-medium text-zinc-950"
      >
        Back to dashboard
      </Link>
    </div>
  );
}
