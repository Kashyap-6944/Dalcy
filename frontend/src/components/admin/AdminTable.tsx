"use client";

import type { ReactNode } from "react";
import type { AdminPagination } from "@/api/adminApi";

export function AdminSearch({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
}) {
  return (
    <input
      type="search"
      value={value}
      onChange={(event) => onChange(event.target.value)}
      placeholder={placeholder}
      className="h-10 w-full max-w-sm rounded-lg border border-white/[0.1] bg-white/[0.04] px-3 text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-white/20 focus:outline-none"
    />
  );
}

export function AdminPager({
  pagination,
  onPage,
}: {
  pagination: AdminPagination;
  onPage: (page: number) => void;
}) {
  if (pagination.total === 0) {
    return null;
  }

  return (
    <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm text-zinc-500">
      <span>
        {pagination.total} result{pagination.total === 1 ? "" : "s"}
      </span>
      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={pagination.page <= 1}
          onClick={() => onPage(pagination.page - 1)}
          className="rounded-lg border border-white/[0.1] px-3 py-1.5 text-zinc-300 disabled:opacity-40"
        >
          Previous
        </button>
        <span>
          {pagination.page} / {Math.max(1, pagination.totalPages)}
        </span>
        <button
          type="button"
          disabled={pagination.page >= pagination.totalPages}
          onClick={() => onPage(pagination.page + 1)}
          className="rounded-lg border border-white/[0.1] px-3 py-1.5 text-zinc-300 disabled:opacity-40"
        >
          Next
        </button>
      </div>
    </div>
  );
}

export function AdminTable({
  columns,
  children,
  empty,
  loading,
}: {
  columns: string[];
  children: ReactNode;
  empty?: boolean;
  loading?: boolean;
}) {
  return (
    <div className="overflow-x-auto rounded-2xl border border-white/[0.08] bg-white/[0.03]">
      <table className="min-w-full text-left text-sm">
        <thead className="border-b border-white/[0.06] text-xs uppercase tracking-wide text-zinc-500">
          <tr>
            {columns.map((column) => (
              <th key={column} className="px-4 py-3 font-medium">
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-white/[0.05] text-zinc-300">
          {loading ? (
            <tr>
              <td className="px-4 py-8 text-zinc-500" colSpan={columns.length}>
                Loading…
              </td>
            </tr>
          ) : empty ? (
            <tr>
              <td className="px-4 py-8 text-zinc-500" colSpan={columns.length}>
                Nothing here yet.
              </td>
            </tr>
          ) : (
            children
          )}
        </tbody>
      </table>
    </div>
  );
}

export function formatWhen(value: string | null | undefined): string {
  if (!value) {
    return "—";
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }
  return date.toLocaleString();
}
