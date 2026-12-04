function Block({ className }: { className: string }) {
  return <div className={`animate-pulse rounded-xl bg-surface-2 motion-reduce:animate-none ${className}`} />
}

export function CampaignsSkeleton() {
  return (
    <div
      data-testid="campaigns-v2"
      aria-busy="true"
      className="mx-auto flex w-full max-w-[1208px] flex-col gap-10 px-4 py-6 sm:px-6 md:px-10 md:py-10"
    >
      <span className="sr-only">Loading Campaigns</span>
      <div className="flex flex-col gap-3">
        <Block className="h-10 w-56 sm:h-[44px]" />
        <Block className="h-5 w-72 max-w-full" />
      </div>
      <Block className="h-[420px] w-full rounded-[20px]" />
      <div className="flex flex-col gap-3">
        <Block className="h-7 w-80 max-w-full" />
        {[0, 1, 2].map((i) => (
          <Block key={i} className="h-14 w-full" />
        ))}
      </div>
    </div>
  )
}
