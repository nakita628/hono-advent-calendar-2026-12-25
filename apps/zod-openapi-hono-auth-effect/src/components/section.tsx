import type { ReactNode } from 'react'

/**
 * カードの中の、見出しを持つ一区切り。アカウントの 2 段階認証の設定と、ログイン中の端末の一覧に使う。
 * 見出しは `<h2>` で、ページの `<h1>` の下に来る。
 */
export function Section(props: { readonly title: string; readonly children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3 rounded-md border border-border p-4">
      <h2 className="text-md leading-tight font-bold">{props.title}</h2>
      {props.children}
    </section>
  )
}
