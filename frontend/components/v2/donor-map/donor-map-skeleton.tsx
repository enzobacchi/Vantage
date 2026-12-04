/** The donors map while it loads, in the shape of the page. Safe to import from a server component. */

function Block({ className }: { className: string }) {
  return <div className={`animate-pulse rounded-xl bg-surface-2 motion-reduce:animate-none ${className}`} />
}

export function DonorMapSkeleton() {
  return (
    <div
      data-testid="donor-map-v2"
      aria-busy="true"
      className="mx-auto flex w-full min-w-0 max-w-[1440px] flex-col gap-7 px-4 py-6 text-ink sm:px-6 md:px-10 md:py-10"
    >
      <span className="sr-only">Loading the map</span>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-2">
          <Block className="h-10 w-40" />
          <Block className="h-5 w-56" />
        </div>
        <div className="flex gap-3">
          <Block className="h-11 w-36" />
          <Block className="h-11 w-36" />
        </div>
      </div>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start">
        <Block className="h-[56vh] min-h-[360px] w-full rounded-[20px] md:h-[min(72vh,760px)] md:min-h-[420px]" />
        <div className="flex min-w-0 flex-col gap-5 rounded-[20px] border border-border p-6">
          <Block className="h-7 w-36" />
          <Block className="h-11 w-full" />
          <Block className="h-11 w-full" />
          <Block className="h-11 w-full" />
          <Block className="h-11 w-full" />
        </div>
      </div>
    </div>
  )
}
