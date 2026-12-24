import type { ReactNode } from 'react'

/** どのページも中身を載せるカード。ページの `<main>` でもあり、各ルートはちょうど 1 つ描画する。 */
export function Card(props: { readonly children: ReactNode }) {
  return (
    <main className="w-full max-w-100 rounded-lg border border-border bg-surface p-8 shadow-card [@media(max-width:480px)]:p-6">
      {props.children}
    </main>
  )
}
