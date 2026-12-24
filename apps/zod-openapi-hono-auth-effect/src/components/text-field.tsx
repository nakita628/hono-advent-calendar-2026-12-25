import type { ComponentProps } from 'react'

/**
 * ラベル付きのテキスト入力。ラベルが入力欄を包んでいるので、文字を押すと入力欄にフォーカスが移り、
 * 2 つをつなぐ `id` も要らない。
 */
export function TextField({
  label,
  ...props
}: Omit<ComponentProps<'input'>, 'className' | 'style'> & { readonly label: string }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-sm font-semibold text-text">{label}</span>
      <input
        {...props}
        className="w-full rounded-md border border-border-strong bg-surface px-3 py-2 font-sans text-md text-text transition-[border-color] outline-none focus-visible:border-focus focus-visible:outline-2 focus-visible:outline-focus focus-visible:outline-solid [&:hover:not(:focus-visible)]:border-text"
      />
    </label>
  )
}
