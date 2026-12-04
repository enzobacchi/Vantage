function Block({ className }: { className: string }) {
  return <div className={`animate-pulse rounded-xl bg-surface-2 motion-reduce:animate-none ${className}`} />
}

/** The list's rows while they load. Safe to import from a server component. */
export function GiftsListSkeleton() {
  return (
    <div aria-busy="true">
      <span className="sr-only">Loading gifts</span>
      {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
        <div key={i} className={`flex min-h-[60px] items-center gap-4 px-5 ${i > 0 ? "border-t border-border" : ""}`}>
          <Block className="size-5 shrink-0" />
          <Block className="h-5 w-40 max-w-full" />
          <Block className="ml-auto hidden h-5 w-24 sm:block" />
        </div>
      ))}
    </div>
  )
}

/** The Giving screen while it loads, in the shape of the page. Safe to import from a server component. */
export function GivingSkeleton() {
  return (
    <div
      data-testid="giving-v2"
      aria-busy="true"
      className="mx-auto flex w-full min-w-0 max-w-[1440px] flex-col gap-7 px-4 py-6 text-ink sm:px-6 md:px-10 md:py-10"
    >
      <span className="sr-only">Loading giving</span>
      <div className="flex items-end justify-between gap-4">
        <Block className="h-10 w-40" />
        <Block className="h-11 w-48" />
      </div>
      <Block className="h-11 w-60 rounded-none" />
      <div className="flex flex-col gap-3">
        <Block className="h-[52px] w-full max-w-[720px] rounded-2xl" />
        <div className="flex flex-wrap gap-2">
          {[0, 1, 2, 3].map((i) => (
            <Block key={i} className="h-10 w-36 rounded-full" />
          ))}
        </div>
      </div>
      <div className="min-w-0 overflow-hidden rounded-[20px] border border-border">
        <GiftsListSkeleton />
      </div>
    </div>
  )
}
