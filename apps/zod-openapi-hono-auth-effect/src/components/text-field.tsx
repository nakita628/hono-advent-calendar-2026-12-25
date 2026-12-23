import type { ComponentProps } from 'react'

export function TextField({
  label,
  ...props
}: ComponentProps<'input'> & { readonly label: string }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-sm">{label}</span>
      <input {...props} className="rounded border border-gray-300 px-3 py-2" />
    </label>
  )
}
