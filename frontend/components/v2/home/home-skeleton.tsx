function Block({ className }: { className: string }) {
  return <div className={`animate-pulse rounded-xl bg-surface-2 motion-reduce:animate-none ${className}`} />
}

export function HomeSkeleton() {
  return (
    <div
      data-testid="home-v2"
      aria-busy="true"
      className="mx-auto flex w-full max-w-[1208px] flex-col gap-10 px-4 py-6 sm:px-6 md:px-10 md:py-10"
    >
      <span className="sr-only">Loading Home</span>
      <div className="flex flex-col gap-3">
        <Block className="h-10 w-full max-w-[420px] sm:h-[50px]" />
        <Block className="h-5 w-48" />
      </div>
      <div className="flex flex-wrap items-start gap-10">
        <div className="flex min-w-0 flex-[999_1_560px] flex-col gap-4">
          <Block className="h-7 w-32" />
          {[0, 1, 2].map((i) => (
            <Block key={i} className="h-24 w-full rounded-[20px]" />
          ))}
        </div>
        <div className="flex min-w-0 flex-[1_1_340px] flex-col gap-6">
          <Block className="h-52 w-full rounded-[20px]" />
          <Block className="h-80 w-full rounded-[20px]" />
        </div>
      </div>
    </div>
  )
}
