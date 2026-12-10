// Зареждане: сиви контури с преминаващ отблясък (.skel в globals.css) вместо „Зареждане…“.
// <SkeletonRows n={5} /> — редове като в списък; <Skeleton className="h-4 w-32" /> — един контур.
export function Skeleton({ className = '' }: { className?: string }) {
  return <div className={`skel ${className}`} aria-hidden />
}

export function SkeletonRows({ n = 5, className = '' }: { n?: number; className?: string }) {
  const widths = ['w-2/5', 'w-1/3', 'w-1/2', 'w-1/4', 'w-2/5', 'w-1/3']
  return (
    <div className={`bg-white rounded-2xl border border-slate-100 shadow-sm divide-y divide-slate-100 overflow-hidden ${className}`} role="status" aria-label="Зареждане">
      {Array.from({ length: n }).map((_, i) => (
        <div key={i} className="flex items-center gap-4 px-4 py-3.5">
          <div className="flex-1 space-y-1.5">
            <Skeleton className={`h-3.5 ${widths[i % widths.length]}`} />
            <Skeleton className="h-2.5 w-24" />
          </div>
          <Skeleton className="h-8 w-28 rounded-xl" />
          <Skeleton className="h-8 w-20 rounded-xl hidden sm:block" />
        </div>
      ))}
    </div>
  )
}
