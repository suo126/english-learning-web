export default function ReviewLoading() {
  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6" aria-busy="true">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-2">
          <div className="h-7 w-40 animate-pulse rounded-lg bg-[var(--paper-subtle)]" />
          <div className="h-4 w-72 animate-pulse rounded-md bg-[var(--paper-subtle)]" />
        </div>
        <div className="h-9 w-44 animate-pulse rounded-xl bg-[var(--paper-subtle)]" />
      </div>

      <div className="mb-5 flex gap-2">
        <div className="h-10 w-28 animate-pulse rounded-xl bg-[var(--paper-subtle)]" />
        <div className="h-10 w-24 animate-pulse rounded-xl bg-[var(--paper-subtle)]" />
        <div className="h-10 w-24 animate-pulse rounded-xl bg-[var(--paper-subtle)]" />
      </div>

      <div className="space-y-3">
        {[0, 1, 2].map((i) => (
          <div
            key={i}
            className="h-28 w-full animate-pulse rounded-2xl border border-[var(--paper-border)] bg-[var(--paper-surface)]"
          />
        ))}
      </div>
    </div>
  );
}
