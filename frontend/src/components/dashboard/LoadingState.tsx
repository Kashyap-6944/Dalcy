export function LoadingState() {
  return (
    <div className="overflow-hidden rounded-xl border border-white/[0.08] bg-[#0e0e10]/90">
      <div className="grid grid-cols-[1.4fr_1fr_1fr_.6fr_1.2fr_2fr] gap-6 border-b border-white/[0.06] bg-white/[0.02] px-5 py-4">
        {Array.from({ length: 6 }).map((_, index) => (
          <div
            key={index}
            className="h-2.5 w-16 animate-pulse rounded bg-white/[0.07]"
          />
        ))}
      </div>
      {Array.from({ length: 5 }).map((_, row) => (
        <div
          key={row}
          className="grid grid-cols-[1.4fr_1fr_1fr_.6fr_1.2fr_2fr] gap-6 border-b border-white/[0.05] px-5 py-5 last:border-0"
        >
          {Array.from({ length: 6 }).map((_, column) => (
            <div
              key={column}
              className={`h-4 animate-pulse rounded bg-white/[0.055] ${
                column === 5 ? "w-full" : column === 3 ? "w-10" : "w-24"
              }`}
            />
          ))}
        </div>
      ))}
    </div>
  );
}
