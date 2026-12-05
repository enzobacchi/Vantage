function Block({ className }: { className: string }) {
  return <div className={`animate-pulse rounded-xl bg-surface-2 motion-reduce:animate-none ${className}`} />
}

function ListBlock() {
  return (
    <div className="flex flex-col gap-3">
      <Block className="h-7 w-44" />
      <div className="min-w-0 overflow-hidden rounded-[20px] border border-border">
        {[0, 1, 2].map((i) => (
          <div key={i} className={`flex min-h-[68px] items-center gap-4 px-5 ${i > 0 ? "border-t border-border" : ""}`}>
            <div className="flex flex-col gap-2">
              <Block className="h-5 w-56 max-w-full" />
              <Block className="h-4 w-36" />
            </div>
            <Block className="ml-auto size-11 shrink-0 rounded-full" />
          </div>
        ))}
      </div>
    </div>
  )
}

/** The Reports page while it loads, in the shape of the page. Safe to import from a server component. */
export function ReportsSkeleton() {
  return (
    <div
      data-testid="reports-v2"
      aria-busy="true"
      className="mx-auto flex w-full min-w-0 max-w-[1440px] flex-col gap-7 px-4 py-6 text-ink sm:px-6 md:px-10 md:py-10"
    >
      <span className="sr-only">Loading reports</span>
      <Block className="h-10 w-40" />
      <div className="flex flex-col gap-3">
        <Block className="h-5 w-72 max-w-full" />
        <Block className="h-[52px] w-full max-w-[720px] rounded-2xl" />
        <div className="flex flex-wrap gap-2">
          {[0, 1, 2].map((i) => (
            <Block key={i} className="h-10 w-48 max-w-full rounded-full" />
          ))}
        </div>
      </div>
      <ListBlock />
      <ListBlock />
    </div>
  )
}
