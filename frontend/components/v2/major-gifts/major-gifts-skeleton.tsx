function Block({ className }: { className: string }) {
  return <div className={`animate-pulse rounded-xl bg-surface-2 motion-reduce:animate-none ${className}`} />
}

/** Major gifts while it loads, in the shape of the page. Safe to import from a server component. */
export function MajorGiftsSkeleton() {
  return (
    <div
      data-testid="major-gifts"
      aria-busy="true"
      className="mx-auto flex w-full min-w-0 max-w-[1440px] flex-col gap-7 px-4 py-6 text-ink sm:px-6 md:px-10 md:py-10"
    >
      <span className="sr-only">Loading major gifts</span>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <Block className="h-10 w-48" />
        <div className="flex gap-3">
          <Block className="h-11 w-40" />
          <Block className="h-11 w-32" />
        </div>
      </div>
      <Block className="h-7 w-full max-w-[640px]" />
      <div className="grid min-w-0 gap-8 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="flex min-w-0 flex-col gap-8">
          <Block className="h-44 w-full rounded-[20px]" />
          {[0, 1].map((g) => (
            <div key={g} className="flex flex-col gap-1">
              <Block className="mb-2 h-6 w-48" />
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="flex min-h-[68px] items-center gap-4 border-t border-border">
                  <Block className="size-10 shrink-0 rounded-full" />
                  <Block className="h-5 w-48 max-w-full" />
                  <Block className="ml-auto hidden h-5 w-32 sm:block" />
                </div>
              ))}
            </div>
          ))}
        </div>
        <div className="flex min-w-0 flex-col gap-4">
          <Block className="h-6 w-40" />
          <Block className="h-24 w-full" />
          <Block className="h-24 w-full" />
        </div>
      </div>
    </div>
  )
}
