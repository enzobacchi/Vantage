function Block({ className }: { className: string }) {
  return <div className={`animate-pulse rounded-xl bg-surface-2 motion-reduce:animate-none ${className}`} />
}

export function GrantsSkeleton() {
  return (
    <div
      data-testid="grants-page"
      aria-busy="true"
      className="mx-auto flex w-full max-w-[1208px] flex-col gap-10 px-4 py-6 sm:px-6 md:px-10 md:py-10"
    >
      <span className="sr-only">Loading Grants</span>
      <div className="flex flex-col gap-3">
        <Block className="h-10 w-40 sm:h-[44px]" />
        <Block className="h-5 w-80 max-w-full" />
      </div>
      <Block className="h-8 w-full max-w-2xl" />
      <div className="grid grid-cols-[repeat(auto-fill,minmax(min(320px,100%),1fr))] gap-4">
        <Block className="h-40 w-full rounded-[20px]" />
        <Block className="h-40 w-full rounded-[20px]" />
      </div>
      <Block className="h-72 w-full rounded-[20px]" />
    </div>
  )
}
