import { Skel } from "@/components/v2/mailings/shared"

export function EditorSkeleton() {
  return (
    <div
      data-testid="mailing-editor"
      aria-busy="true"
      className="mx-auto flex w-full max-w-[720px] flex-col gap-8 px-4 py-6 sm:px-6 md:px-10 md:py-10 xl:max-w-[1208px]"
    >
      <span className="sr-only">Loading this email</span>
      <div className="flex flex-col gap-3">
        <Skel className="h-6 w-32" />
        <Skel className="h-10 w-72 max-w-full sm:h-[44px]" />
      </div>
      <div className="flex flex-col gap-10 xl:grid xl:grid-cols-[minmax(0,560px)_minmax(0,640px)] xl:gap-x-10">
        <div className="flex flex-col gap-4">
          <Skel className="h-7 w-48" />
          {[0, 1, 2, 3].map((i) => (
            <Skel key={i} className="h-11 w-full" />
          ))}
        </div>
        <div className="flex flex-col gap-4 xl:col-start-2 xl:row-span-3 xl:row-start-1">
          <Skel className="h-7 w-32" />
          <Skel className="h-[480px] w-full rounded-[20px]" />
        </div>
        <div className="flex flex-col gap-4">
          <Skel className="h-7 w-48" />
          <Skel className="h-11 w-full" />
          <Skel className="h-28 w-full" />
        </div>
      </div>
    </div>
  )
}
