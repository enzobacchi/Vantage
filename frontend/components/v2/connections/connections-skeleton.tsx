function Block({ className }: { className: string }) {
  return <div className={`animate-pulse rounded-xl bg-surface-2 motion-reduce:animate-none ${className}`} />
}

export function ConnectionsSkeleton() {
  return (
    <div
      data-testid="connections-v2"
      aria-busy="true"
      className="mx-auto flex w-full max-w-[1208px] flex-col gap-10 px-4 py-6 sm:px-6 md:px-10 md:py-10"
    >
      <span className="sr-only">Loading Connections</span>
      <div className="flex flex-col gap-4">
        <Block className="h-10 w-56" />
        <Block className="h-16 w-full max-w-[640px]" />
      </div>
      <div className="flex flex-col gap-4">
        <Block className="h-7 w-52" />
        <Block className="h-20 w-full" />
      </div>
      <div className="flex flex-col gap-4">
        <Block className="h-7 w-44" />
        <Block className="h-24 w-full" />
        <Block className="h-24 w-full" />
        <Block className="h-24 w-full" />
      </div>
      <div className="flex flex-col gap-3">
        <Block className="h-7 w-52" />
        <Block className="h-5 w-full max-w-[420px]" />
        <Block className="h-11 w-36" />
      </div>
      <div className="flex flex-col gap-3">
        <Block className="h-7 w-48" />
        <Block className="h-5 w-full max-w-[520px]" />
        <Block className="h-11 w-44" />
      </div>
    </div>
  )
}
