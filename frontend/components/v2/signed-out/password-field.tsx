"use client"

import * as React from "react"

import { cn } from "@/lib/utils"

import { FIELD_HELP, FIELD_INPUT, FIELD_LABEL } from "./signed-out-shell"

interface PasswordFieldProps {
  id: string
  label: string
  value: string
  onChange: (value: string) => void
  autoComplete: "current-password" | "new-password"
  help?: string
  error?: string | null
  required?: boolean
  minLength?: number
  labelAside?: React.ReactNode
  inputRef?: React.Ref<HTMLInputElement>
}

/** A password input with a Show / Hide text button inside its right edge. */
export function PasswordField({
  id,
  label,
  value,
  onChange,
  autoComplete,
  help,
  error,
  required,
  minLength,
  labelAside,
  inputRef,
}: PasswordFieldProps) {
  const [shown, setShown] = React.useState(false)
  const helpId = `${id}-help`
  const errorId = `${id}-error`
  const describedBy = [help ? helpId : null, error ? errorId : null].filter(Boolean).join(" ") || undefined

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-3">
        <label htmlFor={id} className={FIELD_LABEL}>
          {label}
        </label>
        {labelAside}
      </div>
      <div className="relative">
        <input
          ref={inputRef}
          id={id}
          type={shown ? "text" : "password"}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          autoComplete={autoComplete}
          required={required}
          minLength={minLength}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          className={cn(FIELD_INPUT, "pr-16")}
        />
        <button
          type="button"
          aria-pressed={shown}
          aria-controls={id}
          onClick={() => setShown((s) => !s)}
          className="absolute inset-y-0 right-0 inline-flex min-h-11 min-w-14 cursor-pointer items-center justify-center rounded-xl px-3 text-sm font-semibold text-indigo-text transition-colors duration-150 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo motion-reduce:transition-none"
        >
          {shown ? "Hide" : "Show"}
        </button>
      </div>
      {help && (
        <p id={helpId} className={FIELD_HELP}>
          {help}
        </p>
      )}
      {error && (
        <p id={errorId} role="alert" className="m-0 text-sm leading-5 text-red">
          {error}
        </p>
      )}
    </div>
  )
}
