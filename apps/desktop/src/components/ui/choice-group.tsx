import type { ReactNode } from 'react'

export function ChoiceGroup<T extends string>({ id, label, value, onChange, options, disabled, selectedDetails }: {
  id: string
  label: string
  value: T
  onChange: (value: T) => void
  options: readonly { value: T; label: string; description: string }[]
  disabled?: boolean
  selectedDetails?: ReactNode
}) {
  return <fieldset id={id} disabled={disabled} className="min-w-0">
    <legend className="mb-2 text-sm font-semibold">{label}</legend>
    <div className="rounded-lg border border-domus-border divide-y divide-domus-border">
      {options.map(option => <div key={option.value} className="relative">
        <label className="flex cursor-pointer items-start gap-3 px-3 py-2.5 transition-colors hover:bg-domus-paper has-[:checked]:bg-domus-accent-soft has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:-outline-offset-2 has-[:focus-visible]:outline-domus-accent">
        <input type="radio" name={id} value={option.value} checked={value === option.value} onChange={() => onChange(option.value)} className="mt-1 shrink-0" />
        <span className="min-w-0">
          <span className="block text-sm font-semibold">{option.label}</span>
          <span className="mt-0.5 block text-xs text-domus-muted">{option.description}</span>
        </span>
        </label>
        {option.value === value && selectedDetails}
      </div>)}
    </div>
  </fieldset>
}
