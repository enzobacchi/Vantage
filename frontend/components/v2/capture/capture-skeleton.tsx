/** Two card-shaped placeholders while Scout reads the note. */
export function CaptureSkeleton() {
  return (
    <div aria-busy="true" data-testid="capture-skeleton" className="flex flex-col">
      <span role="status" className="sr-only">
        Scout is reading your note
      </span>
      {[0, 1].map((i) => (
        <div key={i} aria-hidden="true" className={`flex flex-col gap-4 p-5 ${i > 0 ? "border-t border-border" : ""}`}>
          <div className="flex items-center gap-3">
            <div className="size-10 shrink-0 animate-pulse rounded-full bg-surface-2 motion-reduce:animate-none" />
            <div className="h-5 w-40 animate-pulse rounded-full bg-surface-2 motion-reduce:animate-none" />
          </div>
          <div className="h-7 w-32 animate-pulse rounded-full bg-surface-2 motion-reduce:animate-none" />
          <div className="h-5 w-full max-w-md animate-pulse rounded-full bg-surface-2 motion-reduce:animate-none" />
          <div className="h-3 w-full max-w-xs animate-pulse rounded-full bg-surface-2 motion-reduce:animate-none" />
        </div>
      ))}
    </div>
  )
}
