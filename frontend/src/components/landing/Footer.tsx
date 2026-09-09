import Link from "next/link";

export function Footer() {
  return (
    <footer className="border-t border-white/[0.06] py-12">
      <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-6 px-6 sm:flex-row">
        <div className="flex items-center gap-2.5">
          <div className="flex h-6 w-6 items-center justify-center rounded-md bg-gradient-to-br from-[#5b8def] to-[#3d6fd4]">
            <svg width="12" height="12" viewBox="0 0 14 14" fill="none">
              <path
                d="M3 7h8M7 3l4 4-4 4"
                stroke="white"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </div>
          <span className="text-sm font-medium text-zinc-300">Publy</span>
        </div>

        <p className="text-sm text-zinc-500">
          Publish software, not infrastructure.
        </p>

        <div className="flex items-center gap-6 text-sm text-zinc-500">
          <Link href="/pricing" className="transition-colors hover:text-zinc-300">
            Pricing
          </Link>
          <Link href="/signup" className="transition-colors hover:text-zinc-300">
            Early access
          </Link>
          <Link href="/login" className="transition-colors hover:text-zinc-300">
            Log in
          </Link>
          <Link href="/publish" className="transition-colors hover:text-zinc-300">
            Demo
          </Link>
        </div>
      </div>
    </footer>
  );
}
