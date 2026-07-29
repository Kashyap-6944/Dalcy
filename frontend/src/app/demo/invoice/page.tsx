"use client";

import { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  LayoutDashboard,
  FileText,
  Users,
  CreditCard,
  Plus,
  Search,
  Bell,
  ChevronRight,
} from "lucide-react";

type View = "dashboard" | "invoices" | "customers" | "payments";

const NAV = [
  { id: "dashboard" as const, label: "Dashboard", icon: LayoutDashboard },
  { id: "invoices" as const, label: "Invoices", icon: FileText },
  { id: "customers" as const, label: "Customers", icon: Users },
  { id: "payments" as const, label: "Payments", icon: CreditCard },
];

const INVOICES = [
  { id: "INV-1048", customer: "Acme Corp", amount: 2400, status: "Paid", date: "Jul 18, 2026" },
  { id: "INV-1047", customer: "Northwind Ltd", amount: 1850, status: "Pending", date: "Jul 16, 2026" },
  { id: "INV-1046", customer: "Globex Inc", amount: 920, status: "Paid", date: "Jul 12, 2026" },
  { id: "INV-1045", customer: "Initech", amount: 3100, status: "Overdue", date: "Jul 05, 2026" },
  { id: "INV-1044", customer: "Umbrella Co", amount: 640, status: "Paid", date: "Jul 02, 2026" },
  { id: "INV-1043", customer: "Stark Industries", amount: 5200, status: "Pending", date: "Jun 28, 2026" },
];

const CUSTOMERS = [
  { name: "Acme Corp", email: "billing@acme.com", invoices: 12, revenue: "$28,400" },
  { name: "Northwind Ltd", email: "ap@northwind.io", invoices: 8, revenue: "$14,200" },
  { name: "Globex Inc", email: "finance@globex.com", invoices: 5, revenue: "$6,800" },
  { name: "Initech", email: "pay@initech.com", invoices: 15, revenue: "$41,000" },
  { name: "Umbrella Co", email: "accounts@umbrella.co", invoices: 3, revenue: "$2,100" },
];

const PAYMENTS = [
  { id: "pay_8x2k", customer: "Acme Corp", amount: "$2,400", method: "ACH", date: "Jul 18" },
  { id: "pay_9m1p", customer: "Globex Inc", amount: "$920", method: "Card", date: "Jul 12" },
  { id: "pay_3n7q", customer: "Umbrella Co", amount: "$640", method: "Wire", date: "Jul 02" },
  { id: "pay_5t4r", customer: "Acme Corp", amount: "$1,200", method: "ACH", date: "Jun 22" },
];

function statusColor(status: string) {
  switch (status) {
    case "Paid":
      return "bg-emerald-500/15 text-emerald-400";
    case "Pending":
      return "bg-amber-400/15 text-amber-400";
    case "Overdue":
      return "bg-rose-500/15 text-rose-400";
    default:
      return "bg-zinc-500/15 text-zinc-400";
  }
}

function formatMoney(n: number) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  }).format(n);
}

export default function InvoiceApp() {
  const [view, setView] = useState<View>("dashboard");
  const [showCreate, setShowCreate] = useState(false);

  return (
    <div className="flex min-h-screen bg-[#0a0a0c] text-zinc-100">
      {/* Sidebar */}
      <aside className="hidden w-60 shrink-0 flex-col border-r border-white/[0.06] bg-[#0c0c0e] md:flex">
        <div className="flex items-center gap-2.5 border-b border-white/[0.06] px-5 py-5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-sky-500 to-blue-600 text-sm font-bold text-white">
            R
          </div>
          <div>
            <div className="text-sm font-semibold tracking-tight">Runlet</div>
            <div className="text-[11px] text-zinc-500">via Publy</div>
          </div>
        </div>

        <nav className="flex-1 space-y-0.5 p-3">
          {NAV.map((item) => {
            const active = view === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setView(item.id)}
                className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm transition-colors ${
                  active
                    ? "bg-white/[0.07] text-zinc-50"
                    : "text-zinc-500 hover:bg-white/[0.03] hover:text-zinc-300"
                }`}
              >
                <item.icon className="h-4 w-4" strokeWidth={1.75} />
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="border-t border-white/[0.06] p-4">
          <div className="flex items-center gap-3">
            <div className="flex h-8 w-8 items-center justify-center rounded-full bg-white/[0.08] text-xs font-medium">
              JD
            </div>
            <div className="min-w-0">
              <div className="truncate text-sm font-medium">Jane Doe</div>
              <div className="truncate text-[11px] text-zinc-500">
                jane@studio.dev
              </div>
            </div>
          </div>
        </div>
      </aside>

      {/* Main */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top bar */}
        <header className="flex items-center justify-between border-b border-white/[0.06] px-4 py-3 md:px-8">
          <div className="flex items-center gap-3 md:hidden">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-sky-600 text-xs font-bold">
              R
            </div>
            <select
              value={view}
              onChange={(e) => setView(e.target.value as View)}
              className="rounded-lg border border-white/[0.08] bg-white/[0.04] px-2 py-1.5 text-sm"
            >
              {NAV.map((n) => (
                <option key={n.id} value={n.id}>
                  {n.label}
                </option>
              ))}
            </select>
          </div>

          <div className="relative hidden max-w-xs flex-1 md:block">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
            <input
              type="search"
              placeholder="Search…"
              className="w-full rounded-xl border border-white/[0.06] bg-white/[0.03] py-2 pl-9 pr-3 text-sm text-zinc-200 placeholder:text-zinc-600 outline-none focus:border-white/[0.12]"
            />
          </div>

          <div className="ml-auto flex items-center gap-2">
            <button
              type="button"
              className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/[0.06] text-zinc-400 transition-colors hover:bg-white/[0.04] hover:text-zinc-200"
            >
              <Bell className="h-4 w-4" />
            </button>
            <motion.button
              type="button"
              whileHover={{ scale: 1.02 }}
              whileTap={{ scale: 0.98 }}
              onClick={() => {
                setView("invoices");
                setShowCreate(true);
              }}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-sky-500 px-3.5 text-sm font-medium text-white shadow-[0_0_24px_-6px_rgba(14,165,233,0.6)] transition-colors hover:bg-sky-400"
            >
              <Plus className="h-4 w-4" />
              <span className="hidden sm:inline">Create Invoice</span>
            </motion.button>
          </div>
        </header>

        <main className="flex-1 overflow-auto p-4 md:p-8">
          <AnimatePresence mode="wait">
            {view === "dashboard" && (
              <motion.div
                key="dashboard"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.3 }}
              >
                <div className="mb-8">
                  <h1 className="text-2xl font-semibold tracking-tight">
                    Dashboard
                  </h1>
                  <p className="mt-1 text-sm text-zinc-500">
                    Overview of your billing activity
                  </p>
                </div>

                <div className="mb-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  {[
                    { label: "Total Revenue", value: "$24,580", delta: "+12%" },
                    { label: "Invoices", value: "48", delta: "+4" },
                    { label: "Paid", value: "36", delta: "75%" },
                    { label: "Outstanding", value: "$8,170", delta: "12 open" },
                  ].map((stat) => (
                    <div
                      key={stat.label}
                      className="rounded-2xl border border-white/[0.06] bg-white/[0.02] p-5"
                    >
                      <div className="text-xs font-medium text-zinc-500">
                        {stat.label}
                      </div>
                      <div className="mt-2 text-2xl font-semibold tracking-tight">
                        {stat.value}
                      </div>
                      <div className="mt-1 text-xs text-emerald-400">
                        {stat.delta}
                      </div>
                    </div>
                  ))}
                </div>

                <div className="rounded-2xl border border-white/[0.06] bg-white/[0.02]">
                  <div className="flex items-center justify-between border-b border-white/[0.06] px-5 py-4">
                    <h2 className="text-sm font-medium">Recent invoices</h2>
                    <button
                      type="button"
                      onClick={() => setView("invoices")}
                      className="inline-flex items-center gap-1 text-xs text-zinc-500 hover:text-zinc-300"
                    >
                      View all
                      <ChevronRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <div className="divide-y divide-white/[0.04]">
                    {INVOICES.slice(0, 4).map((inv) => (
                      <div
                        key={inv.id}
                        className="flex items-center justify-between px-5 py-3.5"
                      >
                        <div>
                          <div className="text-sm font-medium">{inv.customer}</div>
                          <div className="text-xs text-zinc-500">
                            {inv.id} · {inv.date}
                          </div>
                        </div>
                        <div className="flex items-center gap-3">
                          <span className="text-sm font-medium">
                            {formatMoney(inv.amount)}
                          </span>
                          <span
                            className={`rounded-md px-2 py-0.5 text-[11px] font-medium ${statusColor(inv.status)}`}
                          >
                            {inv.status}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </motion.div>
            )}

            {view === "invoices" && (
              <motion.div
                key="invoices"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.3 }}
              >
                <div className="mb-8 flex items-end justify-between">
                  <div>
                    <h1 className="text-2xl font-semibold tracking-tight">
                      Invoices
                    </h1>
                    <p className="mt-1 text-sm text-zinc-500">
                      Manage and track all invoices
                    </p>
                  </div>
                </div>

                <div className="overflow-hidden rounded-2xl border border-white/[0.06] bg-white/[0.02]">
                  <table className="w-full text-left text-sm">
                    <thead>
                      <tr className="border-b border-white/[0.06] text-xs text-zinc-500">
                        <th className="px-5 py-3 font-medium">Invoice</th>
                        <th className="hidden px-5 py-3 font-medium sm:table-cell">
                          Customer
                        </th>
                        <th className="hidden px-5 py-3 font-medium md:table-cell">
                          Date
                        </th>
                        <th className="px-5 py-3 font-medium">Amount</th>
                        <th className="px-5 py-3 font-medium">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/[0.04]">
                      {INVOICES.map((inv) => (
                        <tr
                          key={inv.id}
                          className="transition-colors hover:bg-white/[0.02]"
                        >
                          <td className="px-5 py-3.5 font-mono text-xs text-zinc-300">
                            {inv.id}
                          </td>
                          <td className="hidden px-5 py-3.5 sm:table-cell">
                            {inv.customer}
                          </td>
                          <td className="hidden px-5 py-3.5 text-zinc-500 md:table-cell">
                            {inv.date}
                          </td>
                          <td className="px-5 py-3.5 font-medium">
                            {formatMoney(inv.amount)}
                          </td>
                          <td className="px-5 py-3.5">
                            <span
                              className={`rounded-md px-2 py-0.5 text-[11px] font-medium ${statusColor(inv.status)}`}
                            >
                              {inv.status}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <AnimatePresence>
                  {showCreate && (
                    <motion.div
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      exit={{ opacity: 0 }}
                      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
                      onClick={() => setShowCreate(false)}
                    >
                      <motion.div
                        initial={{ opacity: 0, scale: 0.96, y: 8 }}
                        animate={{ opacity: 1, scale: 1, y: 0 }}
                        exit={{ opacity: 0, scale: 0.96 }}
                        onClick={(e) => e.stopPropagation()}
                        className="w-full max-w-md rounded-2xl border border-white/[0.1] bg-[#121214] p-6 shadow-2xl"
                      >
                        <h3 className="text-lg font-semibold">Create Invoice</h3>
                        <p className="mt-1 text-sm text-zinc-500">
                          Demo mode — form is illustrative.
                        </p>
                        <div className="mt-5 space-y-3">
                          <input
                            placeholder="Customer name"
                            className="w-full rounded-xl border border-white/[0.08] bg-white/[0.03] px-3.5 py-2.5 text-sm outline-none focus:border-sky-500/50"
                            defaultValue="Acme Corp"
                          />
                          <input
                            placeholder="Amount"
                            className="w-full rounded-xl border border-white/[0.08] bg-white/[0.03] px-3.5 py-2.5 text-sm outline-none focus:border-sky-500/50"
                            defaultValue="1,200.00"
                          />
                          <textarea
                            placeholder="Notes"
                            rows={3}
                            className="w-full resize-none rounded-xl border border-white/[0.08] bg-white/[0.03] px-3.5 py-2.5 text-sm outline-none focus:border-sky-500/50"
                            defaultValue="Consulting services — July"
                          />
                        </div>
                        <div className="mt-5 flex justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setShowCreate(false)}
                            className="rounded-xl px-4 py-2 text-sm text-zinc-400 hover:text-zinc-200"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            onClick={() => setShowCreate(false)}
                            className="rounded-xl bg-sky-500 px-4 py-2 text-sm font-medium text-white hover:bg-sky-400"
                          >
                            Create
                          </button>
                        </div>
                      </motion.div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </motion.div>
            )}

            {view === "customers" && (
              <motion.div
                key="customers"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.3 }}
              >
                <div className="mb-8">
                  <h1 className="text-2xl font-semibold tracking-tight">
                    Customers
                  </h1>
                  <p className="mt-1 text-sm text-zinc-500">
                    People and companies you bill
                  </p>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  {CUSTOMERS.map((c) => (
                    <div
                      key={c.name}
                      className="rounded-2xl border border-white/[0.06] bg-white/[0.02] p-5 transition-colors hover:border-white/[0.1]"
                    >
                      <div className="flex items-start justify-between">
                        <div>
                          <div className="font-medium">{c.name}</div>
                          <div className="mt-0.5 text-xs text-zinc-500">
                            {c.email}
                          </div>
                        </div>
                        <div className="flex h-9 w-9 items-center justify-center rounded-full bg-white/[0.06] text-xs font-medium">
                          {c.name
                            .split(" ")
                            .map((w) => w[0])
                            .join("")
                            .slice(0, 2)}
                        </div>
                      </div>
                      <div className="mt-4 flex gap-6 text-xs text-zinc-500">
                        <span>
                          <span className="text-zinc-300">{c.invoices}</span>{" "}
                          invoices
                        </span>
                        <span>
                          <span className="text-zinc-300">{c.revenue}</span>{" "}
                          revenue
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </motion.div>
            )}

            {view === "payments" && (
              <motion.div
                key="payments"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.3 }}
              >
                <div className="mb-8">
                  <h1 className="text-2xl font-semibold tracking-tight">
                    Payments
                  </h1>
                  <p className="mt-1 text-sm text-zinc-500">
                    Incoming payment activity
                  </p>
                </div>
                <div className="overflow-hidden rounded-2xl border border-white/[0.06] bg-white/[0.02]">
                  <div className="divide-y divide-white/[0.04]">
                    {PAYMENTS.map((p) => (
                      <div
                        key={p.id}
                        className="flex items-center justify-between px-5 py-4"
                      >
                        <div>
                          <div className="text-sm font-medium">{p.customer}</div>
                          <div className="mt-0.5 font-mono text-[11px] text-zinc-500">
                            {p.id} · {p.method} · {p.date}
                          </div>
                        </div>
                        <div className="text-sm font-semibold text-emerald-400">
                          +{p.amount}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </main>
      </div>
    </div>
  );
}
