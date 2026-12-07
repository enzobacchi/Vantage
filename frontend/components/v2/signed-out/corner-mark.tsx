/** One very large copy of the mark, drawn in the border colour, behind the page. */
export function CornerMark() {
  return (
    <svg
      viewBox="0 0 32 32"
      aria-hidden="true"
      className="pointer-events-none absolute -right-36 -bottom-40 -z-10 hidden size-[520px] md:block"
    >
      <path
        d="M6 10 16 26 26 10"
        fill="none"
        className="stroke-border"
        strokeWidth={4.2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx={16} cy={8} r={3.4} className="fill-border" />
    </svg>
  )
}
