"use client";

export function AdminConfirm({
  title,
  body,
  confirmLabel,
  pending,
  onClose,
  onConfirm,
}: {
  title: string;
  body: string;
  confirmLabel: string;
  pending?: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center px-4"
      role="dialog"
      aria-modal="true"
    >
      <button
        type="button"
        className="absolute inset-0 bg-black/70"
        aria-label="Close"
        onClick={onClose}
      />
      <div className="relative w-full max-w-md rounded-2xl border border-white/[0.1] bg-[#121214] p-6 shadow-2xl">
        <h2 className="text-lg font-semibold text-zinc-50">{title}</h2>
        <p className="mt-3 whitespace-pre-line text-sm leading-relaxed text-zinc-400">
          {body}
        </p>
        <div className="mt-6 flex flex-wrap justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-10 items-center rounded-lg border border-white/[0.1] px-4 text-sm text-zinc-300 hover:bg-white/[0.04]"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={pending}
            onClick={onConfirm}
            className="inline-flex h-10 items-center rounded-lg bg-white px-4 text-sm font-medium text-zinc-950 disabled:opacity-50"
          >
            {pending ? "Working…" : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
