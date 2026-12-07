function Block({ className }: { className: string }) {
  return <div className={`animate-pulse rounded-xl bg-surface-2 motion-reduce:animate-none ${className}`} />
}

export function TasksSkeleton() {
  return (
    <div
      data-testid="tasks-v2"
      aria-busy="true"
      className="mx-auto flex w-full max-w-[1208px] flex-col gap-8 px-4 py-6 text-ink sm:px-6 md:px-10 md:py-10"
    >
      <span className="sr-only">Loading Tasks</span>
      <div className="flex w-full max-w-[820px] flex-col gap-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Block className="h-9 w-32 sm:h-11" />
          <Block className="h-11 w-36" />
        </div>
        <Block className="h-7 w-full max-w-[420px]" />
        <div className="flex flex-col gap-3">
          <Block className="h-7 w-32" />
          {[0, 1, 2].map((i) => (
            <Block key={i} className="h-16 w-full" />
          ))}
        </div>
      </div>
    </div>
  )
}
