function Block({ className }: { className: string }) {
  return <div className={`animate-pulse rounded-xl bg-surface-2 motion-reduce:animate-none ${className}`} />
}

export function ProfileSkeleton() {
  return (
    <div
      data-testid="profile-v2"
      aria-busy="true"
      className="mx-auto flex w-full max-w-[1208px] flex-col gap-10 px-4 py-6 sm:px-6 md:px-10 md:py-10"
    >
      <span className="sr-only">Loading donor</span>
      <div className="flex flex-wrap items-center gap-4">
        <Block className="size-14 rounded-full sm:size-[72px]" />
        <div className="flex flex-col gap-3">
          <Block className="h-10 w-64 max-w-full" />
          <Block className="h-5 w-48" />
        </div>
      </div>
      <div className="flex flex-wrap items-stretch gap-6">
        <div className="min-w-0 flex-[999_1_560px]">
          <Block className="h-48 w-full rounded-[20px]" />
        </div>
        <div className="min-w-0 flex-[1_1_340px]">
          <Block className="h-48 w-full rounded-[20px]" />
        </div>
      </div>
      <div className="flex flex-wrap items-start gap-10">
        <div className="flex min-w-0 flex-[999_1_560px] flex-col gap-4">
          <Block className="h-7 w-40" />
          {[0, 1, 2, 3].map((i) => (
            <Block key={i} className="h-20 w-full rounded-[20px]" />
          ))}
        </div>
        <div className="flex min-w-0 flex-[1_1_340px] flex-col gap-6">
          <Block className="h-72 w-full rounded-[20px]" />
          <Block className="h-48 w-full rounded-[20px]" />
        </div>
      </div>
    </div>
  )
}
