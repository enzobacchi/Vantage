import { Skel } from "@/components/v2/mailings/shared"

export function MailingsSkeleton() {
  return (
    <div
      data-testid="mailings-v2"
      aria-busy="true"
      className="mx-auto flex w-full max-w-[1208px] flex-col gap-10 px-4 py-6 sm:px-6 md:px-10 md:py-10"
    >
      <span className="sr-only">Loading Mailings</span>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-col gap-3">
          <Skel className="h-10 w-44 sm:h-[44px]" />
          <Skel className="h-5 w-80 max-w-full" />
        </div>
        <Skel className="h-11 w-52" />
      </div>
      {[0, 1].map((section) => (
        <div key={section} className="flex flex-col gap-3">
          <Skel className="h-7 w-32" />
          {[0, 1, 2].map((row) => (
            <Skel key={row} className="h-14 w-full" />
          ))}
        </div>
      ))}
    </div>
  )
}
