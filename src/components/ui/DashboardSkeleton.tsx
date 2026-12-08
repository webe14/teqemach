export function DashboardSkeleton() {
  return (
    <div className="space-y-6 animate-pulse">
      <div className="space-y-2">
        <div className="h-7 w-48 rounded-lg bg-muted" />
        <div className="h-4 w-72 rounded-lg bg-muted/70" />
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {[1, 2, 3].map((i) => (
          <div
            key={i}
            className="h-28 rounded-2xl border border-border bg-card p-5 flex items-center justify-between"
          >
            <div className="space-y-2.5">
              <div className="h-3.5 w-24 rounded bg-muted" />
              <div className="h-7 w-32 rounded bg-muted" />
              <div className="h-3 w-28 rounded bg-muted/70" />
            </div>
            <div className="h-11 w-11 rounded-xl bg-muted" />
          </div>
        ))}
      </div>

      <div className="rounded-2xl border border-border bg-card p-5 space-y-4">
        <div className="h-5 w-40 rounded bg-muted" />
        <div className="space-y-3">
          {[1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="h-12 w-full rounded-xl bg-muted/60" />
          ))}
        </div>
      </div>
    </div>
  );
}
