function Block({ className }: { className: string }) {
  return <div className={`animate-pulse rounded-xl bg-surface-2 motion-reduce:animate-none ${className}`} />
}

/** The donors list while it loads, in the shape of the page. Safe to import from a server component. */
export function DonorsSkeleton() {
  return (
    <div
      data-testid="donors-v2"
      aria-busy="true"
      className="mx-auto flex w-full min-w-0 max-w-[1208px] flex-col gap-7 px-4 py-6 text-ink sm:px-6 md:px-10 md:py-10"
    >
      <span className="sr-only">Loading donors</span>
      <div className="flex flex-col gap-2">
        <Block className="h-10 w-40" />
        <Block className="h-5 w-56" />
      </div>
      <div className="flex flex-col gap-3">
        <Block className="h-[52px] w-full max-w-[720px] rounded-2xl" />
        <div className="flex flex-wrap gap-2">
          {[0, 1, 2, 3, 4].map((i) => (
            <Block key={i} className="h-10 w-32 rounded-full" />
          ))}
        </div>
      </div>
      <div className="min-w-0 overflow-hidden rounded-[20px] border border-border">
        {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
          <div key={i} className={`flex min-h-[68px] items-center gap-4 px-5 ${i > 0 ? "border-t border-border" : ""}`}>
            <Block className="size-10 shrink-0 rounded-full" />
            <Block className="h-5 w-48 max-w-full" />
            <Block className="ml-auto hidden h-5 w-24 sm:block" />
          </div>
        ))}
      </div>
    </div>
  )
}
