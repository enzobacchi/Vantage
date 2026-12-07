import { FieldError } from "@/components/v2/grants/shared"

interface RadioGroupProps<V extends string> {
  legend: string
  name: string
  /** The id given to the first radio, so a first error can take focus. */
  firstId: string
  value: V
  options: { value: V; label: string }[]
  onChange: (value: V) => void
  error?: string
  errorField: string
}

const ROW =
  "flex min-h-11 cursor-pointer items-center gap-3 rounded-xl px-1 text-ink has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-indigo"

/** A group of native radios, each at least 44px tall. */
export function RadioGroup<V extends string>(props: RadioGroupProps<V>) {
  return (
    <fieldset className="m-0 flex min-w-0 flex-col gap-1 border-0 p-0">
      <legend className="mb-1 p-0 font-semibold text-ink">{props.legend}</legend>
      {props.options.map((o, i) => (
        <label key={o.value} className={ROW}>
          <input
            id={i === 0 ? props.firstId : undefined}
            type="radio"
            name={props.name}
            value={o.value}
            checked={props.value === o.value}
            onChange={() => props.onChange(o.value)}
            className="size-5 cursor-pointer accent-indigo"
          />
          {o.label}
        </label>
      ))}
      <FieldError field={props.errorField} message={props.error} />
    </fieldset>
  )
}
