// lint（oxlint）と fmt（oxfmt）の設定。lint/ 自身は lint の対象外（vite.config.ts の lintIgnore）。
//
// 使い方（vite.config.ts）:
//
//   import { defineConfig } from 'vite-plus'
//   import { preset } from './lint/preset'
//
//   export default defineConfig({
//     ...preset({ tailwind: true }),
//     plugins: [react(), cloudflare()],
//     resolve: { tsconfigPaths: true },
//   })
//
// 前提のディレクトリ構成:
//   backend : src/api/*（handlers -> usecases -> services -> infra/db）
//   front   : src/routes, src/features, src/components（API は生成 hooks 経由で呼ぶ）
//
// backend の Effect の書き方は Effect の LLMS.md / AGENTS.md（Using Effect.fn）に合わせる:
//   export const createUser = Effect.fn('createUser')(function* (input) { … }, ...追加の引数)
//   失敗は errors/ の Schema.TaggedError を `return yield* new XxxError(...)` で上げる

import type { OxfmtConfig } from 'vite-plus/fmt'
import type { OxlintConfig, OxlintOverride } from 'vite-plus/lint'

// ---------------------------------------------------------------------------
// import 制限の部品
// ---------------------------------------------------------------------------

// `foo` と `foo/bar` の両方を塞ぐため、ディレクトリ名ごとに glob を 2 本作る。
function dirGlobs(...names: string[]) {
  return names.flatMap((name) => [`**/${name}`, `**/${name}/**`])
}

// `zod` と `zod/v4` の両方を塞ぐため、パッケージ名ごとに glob を 2 本作る。
function pkgGlobs(...names: string[]) {
  return names.flatMap((name) => [name, `${name}/**`])
}

// no-restricted-imports の paths に渡す 1 件分。
type RestrictedPath = {
  name: string
  importNames?: string[]
  message?: string
  allowTypeImports?: boolean
}

// RPC クライアント（hc）を作ってよいのは src/lib の 1 か所だけ。
// 型（InferResponseType）や DetailedError の import は許す。
const restrictedHonoClient: RestrictedPath = {
  name: 'hono/client',
  importNames: ['hc'],
  message: 'Construct the shared client in one place; only `hc` is restricted here.',
  allowTypeImports: true,
}

// useEffect（と、同じ使い方ができる useLayoutEffect）は使わない。
// 処理はイベントハンドラ・ref コールバック・onLoad・ルートの onEnter に書く。
// `React.useEffect` の形は no-restricted-properties で止める。
const effectMessage =
  "Do not use effects. Run the work in an event handler, a ref callback, onLoad, or the route's onEnter; reset state with `key`."
const restrictedEffect: RestrictedPath = {
  name: 'react',
  importNames: ['useEffect', 'useLayoutEffect'],
  message: effectMessage,
}

// どのファイルにも入れる paths。
// override で no-restricted-imports を書くと前の設定が丸ごと置き換わるので、override ごとにこれを入れる。
const commonRestrictedPaths = [restrictedHonoClient, restrictedEffect]

// no-restricted-properties で名指しで止める書き方。どのファイルにも効く。
// override で同じルールを書くと丸ごと上書きされるので、backend の override はこの一覧に足して使う。
const restrictedProperties = [
  {
    object: 'z',
    property: 'any',
    message:
      'z.any() validates nothing. Describe the shape (TypeSpec forbids unknown for the same reason).',
  },
  {
    object: 'z',
    property: 'unknown',
    message:
      'z.unknown() validates nothing. Describe the shape (TypeSpec forbids unknown for the same reason).',
  },
  {
    object: 'sql',
    property: 'raw',
    message:
      'sql.raw() skips placeholders and opens the door to SQL injection. Use the sql`...` template.',
  },
  {
    object: 'page',
    property: 'waitForTimeout',
    message:
      'A fixed sleep is slow and still flaky. Wait for a condition with expect(...) instead.',
  },
  {
    object: 'React',
    property: 'useEffect',
    message: effectMessage,
  },
  {
    object: 'React',
    property: 'useLayoutEffect',
    message: effectMessage,
  },
]

// JWT の署名・検証とハッシュを Web Crypto で手書きさせない（backend）。JWT / JWE は jose、ハッシュは Hono の
// ヘルパーを使う。乱数（crypto.getRandomValues）はどちらにも用意がないので止めない。
const honoCryptoMessage =
  'Do not hand-roll signing, encryption or hashing with Web Crypto. Use jose for JWTs and JWEs (`SignJWT` / `jwtVerify`, `EncryptJWT` / `jwtDecrypt`) and `sha256` of hono/utils/crypto for hashes. (`crypto.getRandomValues` is fine: neither has a helper for random values.)'

// `../` の import は禁止する。ファイルを移すたびに壊れるので、フォルダをまたぐときは `@/` のエイリアスを使う
// （同じフォルダの `./` はよい）。patterns も override で丸ごと置き換わるので、override ごとにこれを入れる。
const parentRelativeImport = {
  group: ['../*', '../**'],
  message:
    'Import across folders with the `@/` alias, not `../`. Only same-folder `./` imports are relative.',
}

// 共通の paths と patterns だけを入れた no-restricted-imports。
const onlyHonoClientBan: NonNullable<OxlintOverride['rules']> = {
  'no-restricted-imports': [
    'error',
    { paths: commonRestrictedPaths, patterns: [parentRelativeImport] },
  ],
}

// `files` から `group` への import を禁止する override を作る。
//
// 注意: override で同じルールを書くと、前の設定はマージされず丸ごと上書きされる。
// そのため共通の paths（hc と useEffect の禁止）を毎回いっしょに入れている。
// また patterns では allowTypeImports が効かないので、型 import も禁止される。
function importBoundary(
  files: string[],
  group: string[],
  message: string,
  extraPaths: RestrictedPath[] = [],
  extraPatterns: { group: string[]; message: string }[] = [],
) {
  return {
    files,
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [...commonRestrictedPaths, ...extraPaths],
          patterns: [{ group, message }, ...extraPatterns, parentRelativeImport],
        },
      ],
    },
    // 型は推論に任せ、'error' が string に広がらないよう OxlintOverride として確かめる
  } satisfies OxlintOverride
}

// ---------------------------------------------------------------------------
// lint の基本設定
// ---------------------------------------------------------------------------

// ここに書いたものだけが有効になる（既定の 4 つ eslint〜oxc も書く必要がある）。
const plugins: NonNullable<OxlintConfig['plugins']> = [
  'eslint',
  'typescript',
  'unicorn',
  'oxc',
  'import',
  'promise',
  'react',
  'jsx-a11y',
  'vitest',
]

// カテゴリ単位で有効にするのはこの 3 つ。
// style / restriction は互いに矛盾するルールを含むので、必要なものだけ個別に有効にする。
const categories: NonNullable<OxlintConfig['categories']> = {
  correctness: 'error',
  suspicious: 'error',
  perf: 'error',
}

// 各ルールのコメントは次の形で書く:
//   目的: 何を防ぐためのルールか
//   NG:   エラーになる書き方
//   OK:   正しい書き方
const rules: NonNullable<OxlintConfig['rules']> = {
  // =========================================================================
  // 無効にするルール（このコードベースの書き方と合わないもの）
  // OK に書いた書き方を許すために off にしている。
  // =========================================================================

  // 目的: 古い JSX 変換向けに React の import を強制するルール。今の JSX 変換では不要。
  // OK:   import { useState } from 'react'  // React 自体を import しなくてよい
  'react/react-in-jsx-scope': 'off',

  // 目的: 外側と同じ名前の変数を禁止するルール。Effect の Match.tag で同名の error を使うため無効。
  // OK:   onFailure: (error) => Match.value(error).pipe(Match.tag('NotFoundError', (error) => ...))
  'no-shadow': 'off',

  // 目的: `_` で始まる名前を禁止するルール。Effect のエラーは `_tag` で判別するため無効。
  // OK:   if (error._tag === 'NotFoundError') { ... }
  'no-underscore-dangle': 'off',

  // 目的: vi.fn に型引数を強制するルール。実装を渡せば型が決まるので不要。
  // OK:   const fetchUser = vi.fn(async () => user)
  'vitest/require-mock-type-parameters': 'off',

  // 目的: role 属性より HTML タグを使わせるルール。インライン SVG は <img> にできないので無効。
  // OK:   <svg role="img" aria-label="ロゴ">...</svg>
  'jsx-a11y/prefer-tag-over-role': 'off',

  // 目的: map の中での spread を禁止するルール。フィールドを足すときに使うので無効。
  // OK:   posts.map((post) => ({ ...post, isMine: post.authorId === viewerId }))
  'oxc/no-map-spread': 'off',

  // 目的: ループ内の await を禁止するルール。seed などは順番に実行する必要があるので無効。
  // OK:   for (const user of users) { await db.insert(users).values(user) }
  'no-await-in-loop': 'off',

  // 目的: 値を受け取らない import を禁止するルール。CSS などの読み込みで使うので無効。
  // OK:   import './style.css'
  'import/no-unassigned-import': 'off',

  // 目的: default import に named export と同じ名前を付けるのを禁止するルール。
  //       react-hot-toast のように default と named が同名のライブラリで誤検知するので無効。
  // OK:   import toast from 'react-hot-toast'
  //       toast.success('保存しました')
  'import/no-named-as-default': 'off',
  'import/no-named-as-default-member': 'off',

  // 目的: 関数の return の有無を揃えさせるルール。Hono の middleware と合わないので無効。
  // OK:   if (!token) return c.json(problem, 401)
  //       await next()  // 最後は何も返さない
  'typescript/consistent-return': 'off',

  // =========================================================================
  // 有効にするルール：バグを防ぐ
  // =========================================================================

  // 目的: 関数スコープで巻き上げが起きる var を使わせない。
  // NG:   var count = 0
  // OK:   const count = 0
  'no-var': 'error',

  // 目的: 再代入しない変数は const にして、値が変わらないことを示す。
  // NG:   let name = 'taro'  // 再代入なし
  // OK:   const name = 'taro'
  'prefer-const': 'error',

  // 目的: == の暗黙の型変換による比較ミスを防ぐ。
  // NG:   if (count == '0')
  // OK:   if (count === 0)
  eqeqeq: 'error',

  // 目的: デバッグ用の console.log を残さない。ログは Effect.log を使う。
  // NG:   console.log(user)
  // OK:   Effect.logError('database error', error.cause)
  'no-console': 'error',

  // 目的: parseInt の基数を省略して '08' などの解釈がずれるのを防ぐ。
  // NG:   parseInt(page)
  // OK:   parseInt(page, 10)
  radix: 'error',

  // 目的: map / filter のコールバックで return を書き忘れるのを防ぐ。
  // NG:   users.map((user) => { user.name })
  // OK:   users.map((user) => user.name)
  'array-callback-return': 'error',

  // 目的: any で型チェックを止めない。型が合わないときは zod などで確かめる。
  // NG:   const body: any = await c.req.json()
  // OK:   const body = BodySchema.parse(await c.req.json())
  'typescript/no-explicit-any': 'error',

  // 目的: `!` で null の可能性を隠さない。実行時に落ちる原因になる。
  // NG:   const name = user!.name
  // OK:   if (!user) return ...
  //       const name = user.name
  'typescript/no-non-null-assertion': 'error',

  // 目的: ts-ignore などのコメントで型エラーを黙らせない。
  // NG:   型エラーの行の上に ts-ignore / ts-expect-error のコメントを書く
  // OK:   型エラーそのものを直す
  'typescript/ban-ts-comment': 'error',

  // 目的: ESM に統一し、require を使わせない。
  // NG:   const fs = require('node:fs')
  // OK:   import fs from 'node:fs'
  'typescript/no-require-imports': 'error',

  // 目的: 非推奨（@deprecated）の API を使わず、早めに置き換える。
  // NG:   非推奨と書かれた関数を呼ぶ
  // OK:   ドキュメントにある代わりの関数を呼ぶ
  'typescript/no-deprecated': 'error',

  // 目的: Promise を返す関数を、戻り値を待たない場所に渡さない（エラーが握りつぶされる）。
  // NG:   <form onSubmit={async () => { await save() }}>
  // OK:   <form onSubmit={() => { void save() }}>
  'typescript/no-misused-promises': 'error',

  // 目的: union 型の switch で case の書き漏れを見つける。
  // NG:   switch (feed) { case 'all': ...; case 'following': ... }  // 'bookmarks' がない
  // OK:   switch (feed) { case 'all': ...; case 'following': ...; case 'bookmarks': ... }
  'typescript/switch-exhaustiveness-check': 'error',

  // 目的: 型だけ使う import は `import type` にして、backend のコードがクライアントに混ざるのを防ぐ。
  // NG:   import { AuthUser } from '@/api/routes'  // 型としてしか使っていない
  // OK:   import type { AuthUser } from '@/api/routes'
  'typescript/consistent-type-imports': 'error',

  // 目的: `||` が 0 を「値なし」と扱ってしまうミスを防ぐ。
  //       ただし文字列と boolean は `||` のままでよい（空文字を既定値にする、論理和を取る）。
  // NG:   const rows = query.rows || 20  // rows が 0 でも 20 になる
  // OK:   const rows = query.rows ?? 20
  // OK:   const title = link.title || link.url  // 文字列なので `||` でよい
  'typescript/prefer-nullish-coalescing': [
    'error',
    { ignorePrimitives: { string: true, boolean: true } },
  ],

  // 目的: 文字列と数値を + でつなぐ書き間違いを防ぐ。
  // NG:   '件数: ' + count
  // OK:   `件数: ${count}`
  'typescript/restrict-plus-operands': [
    'error',
    { allowNumberAndString: false, allowBoolean: false, allowNullish: false },
  ],

  // 目的: ルール名を書かずに lint をまとめて無効にするのを防ぐ。
  // NG:   ファイルの先頭に、ルール名なしの eslint-disable コメントを書く
  // OK:   無効にするルール名を書く（例: eslint-disable-next-line no-console）
  'unicorn/no-abusive-eslint-disable': 'error',

  // 目的: 暗黙の型変換をするグローバル関数ではなく、Number の関数を使う。
  // NG:   isNaN(value)
  // OK:   Number.isNaN(value)
  'unicorn/prefer-number-properties': 'error',

  // 目的: Node の組み込みモジュールは `node:` を付けて読み込む（Workers はこの形しか解決できない）。
  // NG:   import { Buffer } from 'buffer'
  // OK:   import { Buffer } from 'node:buffer'
  'unicorn/prefer-node-protocol': 'error',

  // 目的: 循環 import を防ぐ（読み込み順によって undefined になる）。
  // NG:   a.ts が b.ts を import し、b.ts も a.ts を import する
  // OK:   共通部分を c.ts に切り出し、a.ts と b.ts から import する
  'import/no-cycle': 'error',

  // 目的: React の hooks を条件分岐やループの中で呼ばない。
  // NG:   if (isOpen) { const [value, setValue] = useState('') }
  // OK:   const [value, setValue] = useState('')  // コンポーネントの先頭で呼ぶ
  'react/rules-of-hooks': 'error',

  // 目的: React のルール（hooks の規則など）を、無効化コメントで黙らせない。
  // NG:   // eslint-disable-next-line react/rules-of-hooks
  // OK:   hooks をコンポーネントの先頭で呼ぶように書き直す
  'react/rule-suppression': 'error',

  // 目的: コンポーネントを React Compiler が扱える書き方に保つ（今は Compiler を使っていないが、
  //       Compiler が読めないコードは、React の前提から外れた書き方であることが多い）。
  //       correctness に入っている purity / refs / immutability などと同じ、React Compiler 由来のルール。
  // NG:   コンポーネントの中で eval(...) や with 文を使う / Compiler が解析できない書き方をする
  // OK:   ふつうの関数とフックで書く
  'react/syntax': 'error',
  'react/unsupported-syntax': 'error',
  'react/invariant': 'error',
  'react/todo': 'error',

  // 目的: JSX の中に `'` や `>` をそのまま書いて、閉じ忘れや意図しない表示にならないようにする。
  // NG:   <p>don't > this</p>
  // OK:   <p>{"don't > this"}</p>
  'react/no-unescaped-entities': 'error',

  // 目的: Fragment は短い書き方（<>…</>）にそろえる（key が要るときだけ <Fragment key>）。
  // NG:   <Fragment><A /><B /></Fragment>
  // OK:   <><A /><B /></>
  'react/jsx-fragments': 'error',

  // 目的: 名前付きのコンポーネントは function 宣言で書く（書き方をそろえる）。
  // NG:   const Post = () => <div />
  // OK:   function Post() { return <div /> }
  'react/function-component-definition': 'error',

  // 目的: 「こちら」「click here」のような、それだけでは行き先が分からないリンクの文言を禁止する。
  // NG:   <a href="/terms">こちら</a>
  // OK:   <a href="/terms">利用規約</a>
  // 既定の文言は英語だけなので、日本語の曖昧な文言も足す。
  'jsx-a11y/anchor-ambiguous-text': [
    'error',
    {
      words: [
        'click here',
        'here',
        'link',
        'a link',
        'learn more',
        'こちら',
        'ここ',
        'こちらをクリック',
        'ここをクリック',
        'リンク',
        '詳しくはこちら',
        'もっと見る',
      ],
    },
  ],

  // 目的: type のない button が form を送信してしまうのを防ぐ。
  // NG:   <button onClick={close}>閉じる</button>
  // OK:   <button type="button" onClick={close}>閉じる</button>
  'react/button-has-type': 'error',

  // 目的: 新しいタブで開いたページから元のページを操作されないようにする。
  // NG:   <a href={url} target="_blank">
  // OK:   <a href={url} target="_blank" rel="noopener noreferrer">
  'react/jsx-no-target-blank': 'error',

  // 目的: 自分自身との比較（常に true / false）を書き間違いとして見つける。
  // NG:   if (value === value)
  // OK:   if (Number.isNaN(value))
  'no-self-compare': 'error',

  // 目的: switch の case で break / return を忘れて、次の case まで実行されるのを防ぐ。
  // NG:   case 'like': notify(); case 'follow': follow()
  // OK:   case 'like': return notify()
  //       case 'follow': return follow()
  'no-fallthrough': 'error',

  // 目的: default を switch の最後に置き、どの case にも当たらなかったときの処理だと読めるようにする。
  // NG:   switch (type) { default: ...; case 'like': ... }
  // OK:   switch (type) { case 'like': ...; default: ... }
  'default-case-last': 'error',

  // 目的: 既定値のある引数を最後に置く（途中にあると undefined を渡さないと省略できない）。
  // NG:   function paginate(rows = 20, cursor: string) {}
  // OK:   function paginate(cursor: string, rows = 20) {}
  'default-param-last': 'error',

  // 目的: Promise を Error 以外で reject しない（スタックトレースが残らない）。
  // NG:   Promise.reject('failed')
  // OK:   Promise.reject(new Error('failed'))
  'typescript/prefer-promise-reject-errors': 'error',

  // 目的: .catch のコールバックの引数を any ではなく unknown として受け取り、確かめてから使わせる。
  // NG:   promise.catch((error) => toast.error(error.message))
  // OK:   promise.catch((error: unknown) => toast.error(error instanceof Error ? error.message : '失敗しました'))
  'typescript/use-unknown-in-catch-callback-variable': 'error',

  // 目的: 引数も戻り値も分からない Function 型を使わせない。
  // NG:   const handlers: Record<string, Function> = {}
  // OK:   const handlers: Record<string, (event: Event) => void> = {}
  'typescript/no-unsafe-function-type': 'error',

  // 目的: `{}` 型（null と undefined 以外なら何でも入る）を使わせない。
  // NG:   type Props = {}
  // OK:   type Props = Record<string, never>  // 何も受け取らないなら
  'typescript/no-empty-object-type': 'error',

  // 目的: try の中で Promise を await せずに return して、catch で拾えなくなるのを防ぐ。
  // NG:   try { return fetchUser() } catch { ... }
  // OK:   try { return await fetchUser() } catch { ... }
  'typescript/return-await': 'error',

  // 目的: Error 以外を throw しない（スタックトレースが残らない）。
  // NG:   throw 'not found'
  // OK:   throw new Error('not found')
  'no-throw-literal': 'error',

  // 目的: Error は new を付けて作り、Error を作っていることを明示する。
  // NG:   throw Error('not found')
  // OK:   throw new Error('not found')
  'unicorn/throw-new-error': 'error',

  // 目的: new Promise の引数名を resolve / reject にそろえ、取り違えを防ぐ。
  // NG:   new Promise((ok, ng) => ...)
  // OK:   new Promise((resolve, reject) => ...)
  'promise/param-names': 'error',

  // 目的: 文字列の HTML をそのまま埋め込ませない（XSS の原因になる）。
  // NG:   <div dangerouslySetInnerHTML={{ __html: post.text }} />
  // OK:   <div>{post.text}</div>
  'react/no-danger': 'error',

  // 目的: DOM に無い属性（class / for / onclick など HTML の書き方）を JSX に書かせない。
  // NG:   <label class="label" for="email">
  // OK:   <label className="label" htmlFor="email">
  'react/no-unknown-property': 'error',

  // 目的: export した値を後から書き換えさせない（import した側の値が知らないうちに変わる）。
  // NG:   export let currentUser = null
  // OK:   export const currentUser = null
  'import/no-mutable-exports': 'error',

  // 目的: 配列かどうかを instanceof で判定しない（別の realm で作った配列で false になる）。
  // NG:   if (value instanceof Array)
  // OK:   if (Array.isArray(value))
  'unicorn/no-instanceof-array': 'error',

  // 目的: any を広げない。any の値を代入・プロパティ参照・return・引数渡し・呼び出しした時点で止める。
  //       no-explicit-any は `any` と書いた場所しか見ないので、ライブラリの型から入ってくる any はこちらで止める。
  // NG:   const message = error.message  // error が any
  // NG:   return field.state.meta.errors[0]  // errors が any[]
  // OK:   const message = error instanceof Error ? error.message : String(error)
  'typescript/no-unsafe-assignment': 'error',
  'typescript/no-unsafe-member-access': 'error',
  'typescript/no-unsafe-return': 'error',
  'typescript/no-unsafe-argument': 'error',
  'typescript/no-unsafe-call': 'error',

  // 目的: 条件式に boolean 以外を書かせない。null / undefined / 空文字の扱いを書いた人が決める。
  //       `if (bio)` は bio が undefined のときも '' のときも false になり、どちらを意図したかが読めない。
  // NG:   if (user.bio) { ... }  // bio: string | null
  // OK:   if (user.bio !== null && user.bio !== '') { ... }
  //       オブジェクトも同じ（allowNullableObject: false）。「ない」が null なのか undefined なのかを書かせる。
  // NG:   if (!user) { ... }     // user: User | undefined
  // OK:   if (user === undefined) { ... }
  'typescript/strict-boolean-expressions': ['error', { allowNullableObject: false }],

  // 目的: 戻り値の無い（void の）式を値として使わせない。値を返しているように見えて、実際は undefined。
  // NG:   onClick={() => setOpen(false)}  // setOpen は void を返す
  // OK:   onClick={() => { setOpen(false) }}
  'typescript/no-confusing-void-expression': 'error',

  // 目的: void を返す場所（イベントハンドラなど）で値を返さない。返した値は捨てられ、意図が読めない。
  // NG:   onSuccess: () => queryClient.invalidateQueries(...)  // Promise を返している
  // OK:   onSuccess: () => { void queryClient.invalidateQueries(...) }
  'typescript/strict-void-return': 'error',

  // 目的: 正規表現に u フラグを付け、サロゲートペア（絵文字など）を 1 文字として扱う。
  // NG:   /^.{1,15}$/
  // OK:   /^.{1,15}$/u
  'require-unicode-regexp': 'error',

  // 目的: 抜け道になる書き方を名指しで止める。
  // NG:   z.any() / z.unknown()  // 何でも通るスキーマになり、検証が消える（TypeSpec の no-unknown-type と同じ理由）
  // NG:   sql.raw(`... ${input}`)  // drizzle のプレースホルダを通らず、SQL インジェクションの入口になる
  // NG:   await page.waitForTimeout(1000)  // 決め打ちの待ち時間は遅く、それでもたまに落ちる
  // NG:   React.useEffect(...)  // import { useEffect } は no-restricted-imports が止める
  // OK:   z.object({ ... }) / sql`... ${input}` / await expect(locator).toBeVisible()
  'no-restricted-properties': ['error', ...restrictedProperties],

  // 目的: useEffect を使わせない。描画のたびに走る処理は、依存配列の漏れや二重実行の原因になる。
  //       override のないファイル（src/main.tsx など）にも効くように、ここにも置く。
  // NG:   useEffect(() => { setDraft(user.bio) }, [user.bio])
  // OK:   <EditForm key={user.id} />（状態は key で作り直す）/ onClick や ref コールバックの中で処理する
  'no-restricted-imports': [
    'error',
    { paths: commonRestrictedPaths, patterns: [parentRelativeImport] },
  ],

  // =========================================================================
  // 有効にするルール：複雑さの上限（上限は今のコードに合わせている。超えたら関数を分ける）
  // =========================================================================

  // 目的: 1 つの関数の分岐（if / 三項演算子 / && / || / case など）を 15 までにする。
  // NG:   if と三項演算子を 16 個以上含む関数
  // OK:   判断を domain の関数や名前を付けた const に分ける
  complexity: ['error', { max: 15 }],

  // 目的: ブロックの入れ子を 3 段までにする。深くなったら早期 return で浅くする。
  // NG:   if (a) { for (...) { if (b) { if (c) { ... } } } }
  // OK:   if (!a) return ...
  //       for (...) { if (b && c) { ... } }
  'max-depth': ['error', { max: 3 }],

  // 目的: コールバックの入れ子を 3 段までにする。
  // NG:   a(() => b(() => c(() => d(() => ...))))
  // OK:   内側のコールバックに名前を付けて外に出す
  'max-nested-callbacks': ['error', { max: 3 }],

  // =========================================================================
  // 有効にするルール：読みやすくする（今のコードはすでに守っている。崩れないように止める）
  // =========================================================================

  // 目的: return の後の else を書かず、ネストを浅くする。
  // NG:   if (!post) { return notFound() } else { return ok(post) }
  // OK:   if (!post) { return notFound() }
  //       return ok(post)
  'no-else-return': 'error',

  // 目的: else の中に if だけを書かず、else if にする。
  // NG:   } else { if (isFollowing) { ... } }
  // OK:   } else if (isFollowing) { ... }
  'no-lonely-if': 'error',

  // 目的: 関数の最後の何も返さない return を書かない。
  // NG:   function close() { setOpen(false); return }
  // OK:   function close() { setOpen(false) }
  'no-useless-return': 'error',

  // 目的: 名前と値が同じプロパティは省略して書く。
  // NG:   { userId: userId, rows: rows }
  // OK:   { userId, rows }
  'object-shorthand': 'error',

  // 目的: 文字列の連結はテンプレートリテラルで書く。
  // NG:   '/users/' + username
  // OK:   `/users/${username}`
  'prefer-template': 'error',

  // 目的: 計算しないプロパティ名を [] で囲まない。
  // NG:   { ['name']: name }
  // OK:   { name }
  'no-useless-computed-key': 'error',

  // 目的: Array.prototype.includes で書ける indexOf の比較を includes にする。
  // NG:   if (tags.indexOf(tag) !== -1)
  // OK:   if (tags.includes(tag))
  'typescript/prefer-includes': 'error',

  // 目的: 1 件だけ欲しいときに filter(...)[0] と書かず find を使う。
  // NG:   const post = posts.filter((post) => post.id === id)[0]
  // OK:   const post = posts.find((post) => post.id === id)
  'typescript/prefer-find': 'error',

  // 目的: 先頭・末尾の比較は startsWith / endsWith で書く。
  // NG:   if (url.indexOf('https://') === 0)
  // OK:   if (url.startsWith('https://'))
  'typescript/prefer-string-starts-ends-with': 'error',

  // 目的: 末尾の要素は at(-1) で取る。
  // NG:   const last = posts[posts.length - 1]
  // OK:   const last = posts.at(-1)
  'unicorn/prefer-at': 'error',

  // 目的: 全部置き換えるときは replaceAll を使う（/g の付け忘れを防ぐ）。
  // NG:   text.replace(/\n/g, ' ')
  // OK:   text.replaceAll('\n', ' ')
  'unicorn/prefer-string-replace-all': 'error',

  // 目的: 部分文字列は slice で取る（substr は非推奨、substring は負の数の扱いが違う）。
  // NG:   name.substring(0, 10)
  // OK:   name.slice(0, 10)
  'unicorn/prefer-string-slice': 'error',

  // 目的: 今の時刻のミリ秒は Date.now() で取る。
  // NG:   new Date().getTime()
  // OK:   Date.now()
  'unicorn/prefer-date-now': 'error',

  // 目的: 中身の無い要素は自己終了タグで書く。
  // NG:   <Spinner></Spinner>
  // OK:   <Spinner />
  'react/self-closing-comp': 'error',

  // 目的: 要素が 1 つだけの Fragment を書かない。
  // NG:   <><Post post={post} /></>
  // OK:   <Post post={post} />
  'react/jsx-no-useless-fragment': 'error',

  // 目的: true を渡すだけの boolean 属性は値を省略する。
  // NG:   <Input disabled={true} />
  // OK:   <Input disabled />
  'react/jsx-boolean-value': 'error',

  // 目的: 文字列だけの属性・子要素を {} で囲まない。
  // NG:   <Button variant={'ghost'}>{'保存'}</Button>
  // OK:   <Button variant="ghost">保存</Button>
  'react/jsx-curly-brace-presence': 'error',

  // 目的: useState の分割代入を [value, setValue] の名前にそろえる。
  // NG:   const [open, toggle] = useState(false)
  // OK:   const [open, setOpen] = useState(false)
  'react/hook-use-state': 'error',

  // =========================================================================
  // 有効にするルール：テスト
  // =========================================================================

  // 目的: 同じ名前のテストを作らない（失敗したときにどれか分からない）。
  // NG:   it('作れる', ...) が 2 つある
  // OK:   it('作れる', ...) / it('本文が空なら作れない', ...)
  'vitest/no-identical-title': 'error',

  // 目的: 同じ describe に beforeEach などを 2 回書かない。
  // NG:   beforeEach(a); beforeEach(b)
  // OK:   beforeEach(() => { a(); b() })
  'vitest/no-duplicate-hooks': 'error',

  // 目的: beforeEach などはテストより前（describe の先頭）に書く。
  // NG:   it(...); beforeEach(...)
  // OK:   beforeEach(...); it(...)
  'vitest/prefer-hooks-on-top': 'error',

  // 目的: テストの中で if / switch を書かない。入力ごとに別のテストにする（it.each でもよい）。
  // NG:   it('…', () => { if (result.ok) expect(…) })
  // OK:   it.each(cases)('$name', ({ input, expected }) => { expect(f(input)).toBe(expected) })
  'vitest/no-conditional-in-test': 'error',

  // 目的: プリミティブの比較は toBe、長さは toHaveLength で書く（失敗時の表示が分かりやすい）。
  // NG:   expect(count).toEqual(1) / expect(posts.length).toBe(2)
  // OK:   expect(count).toBe(1) / expect(posts).toHaveLength(2)
  'vitest/prefer-to-be': 'error',
  'vitest/prefer-to-have-length': 'error',

  // 目的: 配列の要素・文字列の部分・大小の比較は、意味の分かるマッチャーで書く（失敗時の表示が分かりやすい）。
  // NG:   expect(ids.includes(id)).toBe(true) / expect(count > 0).toBe(true) / expect(a === b).toBe(true)
  // OK:   expect(ids).toContain(id) / expect(count).toBeGreaterThan(0) / expect(a).toBe(b)
  'vitest/prefer-to-contain': 'error',
  'vitest/prefer-comparison-matcher': 'error',
  'vitest/prefer-equality-matcher': 'error',

  // 目的: テストの中で return しない（return の後ろの expect が実行されない）。
  // NG:   test('…', () => { if (skip) return; expect(…) })
  // OK:   test.skipIf(skip)('…', () => { expect(…) })
  'vitest/no-test-return-statement': 'error',

  // 目的: describe の入れ子を浅くし、テスト名が長い文になりすぎないようにする。
  // NG:   describe('a', () => { describe('b', () => { describe('c', () => { … }) }) })  // 既定で 5 段まで
  // OK:   describe('a b c', () => { … })
  'vitest/max-nested-describe': 'error',

  // 目的: テストの関数を test にそろえる（it と混ぜない）。describe の中でも test と書く
  //       （既定では describe の中だけ it になるので、withinDescribe も test にする）。
  // NG:   it('作れる', …)
  // OK:   test('作れる', …)
  'vitest/consistent-test-it': ['error', { fn: 'test', withinDescribe: 'test' }],

  // 目的: テストは describe の中に書く。対象（関数名など）ごとにまとまり、結果の一覧でも何のテストか分かる。
  //       beforeEach などのフックも describe の中に置く。
  //       E2E（Playwright）は custom/e2e-test-in-describe が同じことを見る。
  // NG:   test('1 ページに満たないときは null を返す', …)  // ファイルの直下
  // OK:   describe('makeNextCursor', () => { test('1 ページに満たないときは null を返す', …) })
  'vitest/require-top-level-describe': 'error',

  // =========================================================================
  // 有効にするルール：書き間違い・古い API・危ない API を止める（今のコードはすでに守っている）
  // =========================================================================

  // 目的: 型の上では常に同じ結果になる条件（不要な ?. / ?? / if）を残さない。
  //       型と食い違う防御コードは、型が間違っているか、消し忘れのどちらか。
  // NG:   user?.id  // user は null にならない型
  // OK:   user.id
  'typescript/no-unnecessary-condition': 'error',

  // 目的: 型だけの export は `export type` にする（consistent-type-imports の export 版）。
  // NG:   export * from './auth'  // 中身が型だけ
  // OK:   export type * from './auth'
  'typescript/consistent-type-exports': 'error',

  // 目的: `!!x` / `+x` / `'' + x` のような暗黙の型変換を使わず、何に変えるかを書く。
  // NG:   return !!record
  // OK:   return record !== undefined
  'no-implicit-coercion': 'error',

  // 目的: map / filter などに関数をそのまま渡さない。index や配列も渡されて、引数の多い関数が誤動作する。
  // NG:   ['1', '2'].map(parseInt)  // => [1, NaN]
  // OK:   rows.map((row) => NotificationDomain.makeNotification(row))
  'unicorn/no-array-callback-reference': 'error',

  // 目的: テストのオブジェクト比較は toStrictEqual にする。toEqual は undefined のプロパティや
  //       クラスの違いを見逃す。
  // NG:   expect(meta).toEqual({ title: null })
  // OK:   expect(meta).toStrictEqual({ title: null })
  'vitest/prefer-strict-equal': 'error',

  // 目的: 普通の文字列に `${}` を書く間違いを見つける（テンプレートリテラルのつもりで展開されない）。
  // NG:   const path = '/users/${username}'
  // OK:   const path = `/users/${username}`
  'no-template-curly-in-string': 'error',

  // 目的: `javascript:` の URL を書かせない（XSS の入口になる）。
  // NG:   <a href="javascript:void(0)">
  // OK:   <button type="button" onClick={open}>
  'no-script-url': 'error',

  // 目的: 文字列からコードを作る new Function を使わせない（eval と同じく危ない）。
  // NG:   new Function('a', 'return a + 1')
  // OK:   (a: number) => a + 1
  'no-new-func': 'error',

  // 目的: ブラウザの alert / confirm / prompt を使わせない（タブ全体を止め、見た目も変えられない）。
  //       通知も確認も toast（react-hot-toast）で出す。確認は、答えるまで消えない toast にボタンを置く。
  // NG:   if (confirm('削除しますか？')) remove()
  // OK:   toast((t) => <ConfirmButtons onConfirm={remove} id={t.id} />, { duration: Infinity })
  'no-alert': 'error',

  // 目的: new Promise の executor から値を返さない（返した値は捨てられる）。
  // NG:   new Promise((resolve) => setTimeout(resolve, 100))  // setTimeout の戻り値を返している
  // OK:   new Promise((resolve) => { setTimeout(resolve, 100) })
  'no-promise-executor-return': 'error',

  // 目的: Promise を返す関数に、Promise.resolve / reject で包んだ値を返させない（async ならそのまま返せばよい）。
  // NG:   async function read() { return Promise.resolve(value) }
  // OK:   async function read() { return value }
  'unicorn/no-useless-promise-resolve-reject': 'error',
  'promise/no-return-wrap': 'error',

  // 目的: then の中で then を重ねない（await か、then をつなげて平らに書く）。
  // NG:   a().then(() => b().then(() => c()))
  // OK:   await a(); await b(); await c()
  'promise/no-nesting': 'error',

  // 目的: 失敗は then の第 2 引数ではなく catch で受ける（then の中で起きた失敗も拾える）。
  // NG:   promise.then(onSuccess, onError)
  // OK:   promise.then(onSuccess).catch(onError)
  'promise/prefer-catch': 'error',

  // 目的: case の中で const などを宣言するときは {} で囲む（他の case から見えてしまう）。
  // NG:   case 'like': const label = '…'
  // OK:   case 'like': { const label = '…' }
  'no-case-declarations': 'error',

  // 目的: constructor から値を返さない（new の結果が変わってしまう）。
  // NG:   constructor() { return {} }
  // OK:   constructor() { this.x = 1 }
  'no-constructor-return': 'error',

  // 目的: 自分のプロパティかどうかは Object.hasOwn で確かめる。
  // NG:   obj.hasOwnProperty('id') / Object.prototype.hasOwnProperty.call(obj, 'id')
  // OK:   Object.hasOwn(obj, 'id')
  'no-prototype-builtins': 'error',
  'prefer-object-has-own': 'error',

  // 目的: 配列・オブジェクト・プリミティブはリテラルで作る（new Array(3) は長さ 3 の空配列になる）。
  // NG:   new Array(1, 2) / new Object() / new String('a')
  // OK:   [1, 2] / {} / 'a'
  'no-array-constructor': 'error',
  'no-object-constructor': 'error',
  'no-new-wrappers': 'error',

  // 目的: 代入を式の途中に書かない（比較の書き間違いと見分けが付かない）。
  // NG:   return (user.name = name) / a = b = 0 / (a(), b())
  // OK:   const next = { ...user, name } / 1 行に 1 つの代入
  'no-return-assign': 'error',
  'no-multi-assign': 'error',
  'no-sequences': 'error',

  // 目的: 中身の無いブロックを書かない（catch で失敗を黙って捨てるのを防ぐ）。
  // NG:   catch (error) {}
  // OK:   catch (error) { toast.error('保存できませんでした') }
  'no-empty': 'error',

  // 目的: Symbol に説明を付ける（デバッグ時に何の Symbol か分かる）。
  // NG:   Symbol()
  // OK:   Symbol('session')
  'symbol-description': 'error',

  // 目的: Error には必ずメッセージを付ける。型の確認で失敗するなら TypeError にする。
  // NG:   throw new Error() / if (typeof id !== 'string') throw new Error('…')
  // OK:   throw new Error('投稿が見つかりません') / throw new TypeError('id は文字列にしてください')
  'unicorn/error-message': 'error',
  'unicorn/prefer-type-error': 'error',

  // 目的: undefined との比較は typeof を使わず直接書く。
  // NG:   if (typeof value === 'undefined')
  // OK:   if (value === undefined)
  'unicorn/no-typeof-undefined': 'error',

  // 目的: 文字コードの名前を 'utf-8' にそろえる。
  // NG:   new TextDecoder('UTF8')
  // OK:   new TextDecoder('utf-8')
  'unicorn/text-encoding-identifier-case': 'error',

  // 目的: join の区切り文字を省略しない（既定の ',' に頼らない）。
  // NG:   tags.join()
  // OK:   tags.join(',')
  'unicorn/require-array-join-separator': 'error',

  // 目的: map などの第 2 引数（this）を使わず、アロー関数で書く。
  // NG:   items.map(function (item) { return this.x }, context)
  // OK:   items.map((item) => context.x)
  'unicorn/no-array-method-this-argument': 'error',

  // 目的: checked / value を渡す入力には onChange か readOnly を付ける（付けないと入力できない欄になる）。
  // NG:   <input type="checkbox" checked={done} />
  // OK:   <input type="checkbox" checked={done} onChange={toggle} />
  'react/checked-requires-onchange-or-readonly': 'error',

  // 目的: 古い React の API（cloneElement / Children）を使わない。props で渡す。
  // NG:   React.cloneElement(child, { onClick }) / React.Children.map(children, …)
  // OK:   <Item onClick={onClick} />
  'react/no-clone-element': 'error',
  'react/no-react-children': 'error',

  // 目的: コンポーネントに名前を付ける（React DevTools とエラーの表示で名前が出る）。
  // NG:   export default memo(() => <div />)
  // OK:   export function Post() { return <div /> }
  'react/display-name': 'error',

  // 目的: コンポーネント名は PascalCase で書く。
  // NG:   <post_card />
  // OK:   <PostCard />
  'react/jsx-pascal-case': 'error',

  // 目的: CommonJS / AMD を使わず ESM で書く。import はファイルの先頭にまとめる。
  // NG:   module.exports = { … } / define([...], …) / 処理の途中に import を書く
  // OK:   export const … / ファイルの先頭で import
  'import/no-commonjs': 'error',
  'import/no-amd': 'error',
  'import/first': 'error',

  // 目的: 名前の無い default export を書かない（import する側で名前がばらばらになる）。
  // NG:   export default () => { … }
  // OK:   export default function Page() { … }
  'import/no-anonymous-default-export': 'error',

  // 目的: void は戻り値の型にだけ使う（引数や union に入れると意味が曖昧になる）。
  // NG:   type Callback = (value: void | string) => void
  // OK:   type Callback = (value?: string) => void
  'typescript/no-invalid-void-type': 'error',

  // 目的: 型だけの import は `import type { … }` と書く（`import { type A }` だと実行時に import が残る）。
  // NG:   import { type User } from './user'
  // OK:   import type { User } from './user'
  'typescript/no-import-type-side-effects': 'error',

  // 目的: 型の書き方をそろえる（関数型・コンストラクタの型引数・推論できる型・オーバーロード）。
  // NG:   interface Fn { (): void } / const map: Map<string, number> = new Map() / const count: number = 0
  // OK:   type Fn = () => void / const map = new Map<string, number>() / const count = 0
  'typescript/prefer-function-type': 'error',
  'typescript/consistent-generic-constructors': 'error',
  'typescript/no-inferrable-types': 'error',
  'typescript/unified-signatures': 'error',
  'typescript/adjacent-overload-signatures': 'error',
  'typescript/ban-tslint-comment': 'error',

  // 目的: reduce の初期値に as を付けず、型引数で型を指定する。
  // NG:   items.reduce((acc, item) => …, {} as Record<string, number>)
  // OK:   items.reduce<Record<string, number>>((acc, item) => …, {})
  'typescript/prefer-reduce-type-parameter': 'error',

  // =========================================================================
  // 有効にするルール：意図が伝わる書き方にする（今のコードはすでに守っている）
  // =========================================================================

  // 目的: 「1 つでもあるか」は some、「平らにする」は flat、「一致するか」は test で書く。
  // NG:   posts.find((post) => post.reposted) !== undefined / [].concat(...lists) / text.match(URL_RE) !== null
  // OK:   posts.some((post) => post.reposted) / lists.flat() / URL_RE.test(text)
  'unicorn/prefer-array-some': 'error',
  'unicorn/prefer-array-flat': 'error',
  'unicorn/prefer-regexp-test': 'error',

  // 目的: 意図の分かる新しい API を使う。
  // NG:   text.trimLeft() / JSON.parse(JSON.stringify(value)) / new Response(JSON.stringify(body)) / x > y ? x : y
  // OK:   text.trimStart() / structuredClone(value) / Response.json(body) / Math.max(x, y)
  'unicorn/prefer-string-trim-start-end': 'error',
  'unicorn/prefer-structured-clone': 'error',
  'unicorn/prefer-response-static-json': 'error',
  'unicorn/prefer-math-min-max': 'error',

  // 目的: 三項演算子で書いた ?? / || を、演算子で書く。
  // NG:   name ? name : 'guest'
  // OK:   name || 'guest'
  'unicorn/prefer-logical-operator-over-ternary': 'error',

  // 目的: 使わない catch の引数は書かない。
  // NG:   catch (error) { return null }  // error を使っていない
  // OK:   catch { return null }
  'unicorn/prefer-optional-catch-binding': 'error',

  // 目的: 読みにくい書き方を避ける（即時実行のアロー関数・await の結果へのメンバーアクセス）。
  // NG:   const value = (() => …)() / const { data } = (await res.json()).user
  // OK:   名前を付けた関数に分ける / const body = await res.json()
  'unicorn/no-unreadable-iife': 'error',
  'unicorn/no-await-expression-member': 'error',

  // 目的: 数値の書き方をそろえる。
  // NG:   1.0 / [...(cond ? list : '')]
  // OK:   1 / [...(cond ? list : [])]
  // 16 進数の大文字・小文字（0xff / 0xFF）は oxfmt が決める（小文字に整形する）ので、
  // unicorn/number-literal-case（大文字を要求する）は有効にしない。両方を有効にすると、
  // 整形のあとで lint が落ちる。
  'unicorn/no-zero-fractions': 'error',
  'unicorn/consistent-empty-array-spread': 'error',

  // =========================================================================
  // 有効にするルール：値を書き換えない（新しい値を作って返す）
  // =========================================================================

  // 目的: 引数を書き換えて、呼び出し元の値が知らないうちに変わるのを防ぐ。
  // NG:   const normalize = (user) => { user.name = user.name.trim(); return user }
  // OK:   const normalize = (user) => ({ ...user, name: user.name.trim() })
  // props: true で、引数のプロパティの書き換え（user.name = …）も止める。
  'no-param-reassign': ['error', { props: true }],

  // 目的: ループの中で作った関数が、ループで書き換わる外側の変数を参照してしまうのを防ぐ。
  //       （関数を呼んだ時点の値になり、作った時点の値にならない）
  // NG:   for (const item of items) { total += item.price; logs.push(() => total) }
  // OK:   const logs = items.map((item) => () => item.price)
  'no-loop-func': 'error',

  // 目的: 第 1 引数を書き換える Object.assign ではなく spread を使う。
  // NG:   Object.assign({}, user, { name })
  // OK:   { ...user, name }
  'prefer-object-spread': 'error',

  // 目的: .apply() ではなく spread で引数を渡す。
  // NG:   Math.max.apply(null, numbers)
  // OK:   Math.max(...numbers)
  'prefer-spread': 'error',

  // 目的: 配列への変換は spread で書く。
  // NG:   Array.from(set)
  // OK:   [...set]
  'unicorn/prefer-spread': 'error',

  // 目的: reduce で 1 つずつ書き換えながらオブジェクトを作らない。
  // NG:   pairs.reduce((obj, [key, value]) => ({ ...obj, [key]: value }), {})
  // OK:   Object.fromEntries(pairs)
  'unicorn/prefer-object-from-entries': 'error',

  // 目的: 再代入しない private フィールドは readonly にして、変わらないことを示す。
  // NG:   private client: Client
  // OK:   private readonly client: Client
  'typescript/prefer-readonly': 'error',

  // =========================================================================
  // 自作ルール（詳しくは ./custom.js）
  // =========================================================================

  // 目的: スキーマ（z.* / v.* で作るもの）を名前で見分けられるようにする。
  // NG:   const userSchema = z.object({ ... })
  // OK:   const UserSchema = z.object({ ... })
  'custom/schema-pascal-case': 'error',

  // 目的: スキーマに説明を付け、何を表すかを読めるようにする。
  // NG:   const UserIdSchema = z.string()
  // OK:   const UserIdSchema = z.string().meta({ description: 'ユーザー ID' })
  'custom/schema-meta': 'error',

  // 目的: 検証を通った値を書き換えられないようにする（parse の結果を Readonly 型にする）。
  // .readonly() は浅いので、入れ子の object / array にもそれぞれ付ける。
  // NG:   const UsersSchema = z.array(z.object({ name: z.string() })).readonly()
  // OK:   const UsersSchema = z.array(z.object({ name: z.string() }).readonly()).readonly()
  'custom/schema-readonly': 'error',

  // 目的: z.object の各プロパティにも説明を付ける（生成ドキュメントで読まれるのはここ）。
  // NG:   z.object({ feed: z.enum(['all', 'following']) })
  // OK:   z.object({ feed: z.enum(['all', 'following']).meta({ description: '表示するフィード' }) })
  'custom/schema-property-meta': 'error',

  // 目的: 文字列や数値のスキーマに具体的な値の例を付け、どんな値が入るかを分かるようにする。
  // NG:   z.string().meta({ description: 'ユーザー ID' })
  // OK:   z.string().meta({ description: 'ユーザー ID', example: 'u_01h...' })
  'custom/schema-example': 'error',

  // 目的: example の値がスキーマの型と合っているかを確かめる（間違った例は読む人を誤らせる）。
  // NG:   z.number().meta({ description: '件数', example: '20' })
  // OK:   z.number().meta({ description: '件数', example: 20 })
  'custom/schema-example-type': 'error',

  // 目的: object の example を、スキーマのプロパティと合わせる（プロパティを足した・形を変えたときに、古い例を残さない）。
  // NG:   z.object({ ip: z.string(), userAgent: z.string() }).meta({ example: { ip: '203.0.113.1' } })
  // OK:   z.object({ ip: z.string(), userAgent: z.string() }).meta({ example: { ip: '203.0.113.1', userAgent: 'Mozilla/5.0' } })
  'custom/schema-example-shape': 'error',

  // 目的: スキーマ宣言の間に空行を入れ、どこからどこまでが 1 つのスキーマかを見やすくする。
  // NG:   const ASchema = z.string().meta({ ... })
  //       const BSchema = z.string().meta({ ... })
  // OK:   const ASchema = z.string().meta({ ... })
  //
  //       const BSchema = z.string().meta({ ... })
  'custom/schema-blank-line': 'error',

  // 目的: 名前が UseCase / Service / Domain で終わるものを大文字で始め、層の名前だと分かるようにする。
  // NG:   const postService = { ... }
  // OK:   const PostService = { ... }
  'custom/layer-suffix-pascal-case': 'error',

  // 目的: usecase どうしで呼び合わず、1 つの usecase だけ読めば処理が分かるようにする。
  // NG:   usecases/posts.ts で import { readUser } from './users'
  // OK:   usecases/posts.ts で import * as UserService from '@/api/services'
  'custom/no-usecase-to-usecase': 'error',

  // 目的: service どうしで呼び合わず、組み合わせは usecase に書く。
  // NG:   services/posts.ts で import { readUser } from './users'
  // OK:   usecases/posts.ts で PostService と UserService を順に呼ぶ
  'custom/no-service-to-service': 'error',

  // 目的: domain（純粋な判断）を使うのは usecase だけにする。handler・service・middleware・front からは呼ばない。
  // NG:   features/posts/Post.tsx で import { makePost } from '@/api/domain'
  // OK:   usecases/posts.ts で import * as PostDomain from '@/api/domain'
  'custom/domain-only-from-usecases': 'error',

  // 目的: main.tsp から生成したスキーマ（@/api/routes の XxxSchema）を使うのは handler だけにする。
  //       生成スキーマは HTTP の契約なので、中の層（usecase / service / domain）や画面には持ち込まない。
  // NG:   usecases/users.ts で import { EmailSchema } from '@/api/routes'
  // OK:   handlers/users.ts で import { UserSchema } from '@/api/routes'
  // OK:   usecases/users.ts で email: z.string().brand<'Email'>()  // 同じブランド名を Input に自分で書く
  'custom/generated-schema-in-handlers': 'error',
}

const lintOptions: NonNullable<OxlintConfig['options']> = {
  // 型情報を使うルールを有効にする。
  // メモリ不足で落ちると結果が 0 件に見えるので、怪しいときは GOMEMLIMIT=1000MiB を付けて再実行する。
  typeAware: true,
  // 型チェック（tsc 相当）も一緒に行う。
  typeCheck: true,
  // 不要になった disable コメントをエラーにする。
  reportUnusedDisableDirectives: 'error',
}

// lint しないファイル（依存・ビルド成果物・生成物）。
const baseIgnore = [
  '**/node_modules/**',
  '**/dist/**',
  '**/.cloudflare/**',
  '**/.tanstack/**',
  '**/*.gen.ts',
  'test-results/**',
  'playwright-report/**',
  '**/migrations/**',
] as const

// ---------------------------------------------------------------------------
// preset
// ---------------------------------------------------------------------------

export type PresetOptions = {
  // Tailwind を使うなら true（クラス名を並べ替える）。
  tailwind?: boolean
  // Tailwind の CSS ファイル。省略時は `./src/style.css`。
  stylesheet?: string
  // lint と fmt の両方で無視する追加パス（例: 外部のツールが生成するファイル）。
  extraIgnore?: string[]
  // lint だけで無視する追加パス（整形はする）。
  lintIgnore?: string[]
}

export function preset(options: PresetOptions = {}) {
  const backend = 'src/api'
  const extraIgnore = options.extraIgnore ?? []
  const lintIgnore = options.lintIgnore ?? []

  // 生成されるファイル（main.tsp / schema.prisma から作る）。
  const generated = [
    `${backend}/routes/index.ts`,
    'src/db/schema.ts',
    'src/hooks/index.ts',
    'src/lib/client.ts',
  ] as const

  // main.tsp から生成したコード（routes とスキーマ）。import してよいのは handlers と api/index.ts だけ。
  // スキーマ（XxxSchema）は handlers だけ（custom/generated-schema-in-handlers）。
  const generatedRoutes = ['@/api/routes', '@/api/routes/**']

  // backend の層ごとの import 制限。依存は handlers -> usecases -> services -> infra/db の一方向。
  const layerOverrides = [
    // 目的: handler は usecase だけを呼ぶ。
    // NG:   handlers/posts.ts で import * as PostService from '@/api/services'
    // OK:   handlers/posts.ts で import * as PostUseCase from '@/api/usecases'
    importBoundary(
      [`${backend}/handlers/**`],
      [
        ...dirGlobs('services', 'domain', 'infra', 'db'),
        ...pkgGlobs('drizzle-orm', 'zod'),
        'cloudflare:workers',
      ],
      'Handlers depend on usecases only. Services, domain, infra, bindings (cloudflare:workers), drizzle and zod all belong behind a usecase.',
    ),
    // 目的: usecase は service と domain だけを呼ぶ。DB や R2 のバインディング（cloudflare:workers）は service 越しに触る。
    // NG:   usecases/posts.ts で import { db } from '@/api/infra'
    // OK:   usecases/posts.ts で import * as PostService from '@/api/services'
    importBoundary(
      [`${backend}/usecases/**`],
      [
        ...dirGlobs('handlers', 'middleware', 'infra', 'db'),
        ...pkgGlobs('drizzle-orm'),
        'cloudflare:workers',
        ...generatedRoutes,
      ],
      'Usecases may only call services and domain. Infra, bindings (cloudflare:workers), drizzle and the generated contract (@/api/routes) stay out: declare the shape a usecase needs in its own Input schema.',
    ),
    // 目的: service は infra（DB）だけを使う。判断や日付の整形は usecase で行う。
    // NG:   services/posts.ts で import { format } from 'date-fns'
    // OK:   services/posts.ts で import { db } from '@/api/infra'
    importBoundary(
      [`${backend}/services/**`],
      [
        ...dirGlobs('handlers', 'usecases', 'middleware', 'domain'),
        ...pkgGlobs('date-fns'),
        ...generatedRoutes,
      ],
      'Services depend on infra (db, drizzle) only. Domain decisions and date formatting belong in a usecase, and the generated contract (@/api/routes) belongs to handlers.',
    ),
    // 目的: middleware は認証などの前処理だけをする。トークンの検証は service、リフレッシュのような判断を含む処理は
    //       usecase に任せ、DB は直接触らない。
    // NG:   middleware/index.ts で import { db } from '@/api/infra' / import * as PostDomain from '@/api/domain'
    // OK:   middleware/index.ts で import * as JwtService from '@/api/services' / import * as AuthUseCase from '@/api/usecases'
    importBoundary(
      [`${backend}/middleware/**`],
      [
        ...dirGlobs('handlers', 'domain', 'infra', 'db'),
        ...pkgGlobs('drizzle-orm'),
        'cloudflare:workers',
        ...generatedRoutes,
      ],
      'Middleware only does request pre-processing (auth). Verify tokens through a service and leave decisions to a usecase; handlers, domain, infra, bindings (cloudflare:workers), drizzle and the generated contract (@/api/routes) stay out.',
    ),
    // 目的: 層ではない共通の置き場（定数・失敗の型・Hono の Env 型）を、層と契約に依存させない。
    //       ここが層を import すると、層から共通の置き場への import と合わせて循環する。
    // NG:   lib/auth.ts で import * as JwtService from '@/api/services' / import { UserSchema } from '@/api/routes'
    // OK:   lib/auth.ts で import type * as z from 'zod'
    importBoundary(
      [`${backend}/lib/**`, `${backend}/constants/**`, `${backend}/errors/**`],
      [
        ...dirGlobs('handlers', 'usecases', 'services', 'domain', 'middleware', 'infra', 'db'),
        ...pkgGlobs('drizzle-orm'),
        'cloudflare:workers',
        ...generatedRoutes,
      ],
      'lib/, constants/ and errors/ are shared by every layer, so they depend on no layer, no binding and not on the generated contract (@/api/routes).',
    ),
    // 目的: api/index.ts は、ルート・handler・middleware を組み立てて Hono のアプリにするだけ。
    // NG:   api/index.ts で import * as PostService from '@/api/services' / import { db } from '@/api/infra'
    // OK:   api/index.ts で import { getPostsRouteHandler } from '@/api/handlers'
    importBoundary(
      [`${backend}/index.ts`],
      [
        ...dirGlobs('usecases', 'services', 'domain', 'infra', 'db'),
        ...pkgGlobs('drizzle-orm'),
        'cloudflare:workers',
      ],
      'api/index.ts only wires routes, handlers and middleware into the app. Business logic, data access and bindings (cloudflare:workers) belong behind a handler.',
    ),
    // domain の import は、下の overrides の custom/domain-import-allowlist（zod と domain だけ許す）で縛る。
    // 禁止リスト（importBoundary）だと、新しいライブラリを足すたびに漏れるため。
  ]

  // 目的: front から backend を import させない（クライアントのバンドルに入ってしまうため）。
  // NG:   import * as PostService from '@/api/services'
  // NG:   import { getPostsRoute } from '@/api/routes'  // 値として import している
  // OK:   import { useAuthMe } from '@/hooks'
  // OK:   import type { getPostsRoute } from '@/api/routes'
  // 例外: @/api/routes は型だけ import してよい。domain は custom/domain-only-from-usecases で禁止している。
  const backendFromFront = [
    ...dirGlobs('api/services', 'api/usecases', 'api/infra', 'api/middleware', 'api/errors'),
    '@/api', // Hono アプリ本体
    '**/api/index',
    ...dirGlobs('db'),
    ...pkgGlobs('drizzle-orm'),
    'cloudflare:workers',
  ]
  const routesTypesOnly: RestrictedPath = {
    name: '@/api/routes',
    message:
      'Share the generated contract as types only; importing its values pulls the OpenAPI runtime into the client bundle.',
    allowTypeImports: true,
  }
  const frontOverride = importBoundary(
    ['src/routes/**', 'src/features/**'],
    backendFromFront,
    'Frontend code talks to the API over HTTP (generated hooks / the shared client). Backend modules would end up in the client bundle.',
    [routesTypesOnly],
  )

  // 目的: components/ には純粋な部品（props を受け取って表示するだけ）だけを置く。
  //       データの取得・更新・画面の移動は features に、組み合わせは routes に書く。
  //       状態・ref・context・フォームの状態を読む hook と class コンポーネントも使わない（同じ props なら同じ見た目にする）。
  // NG:   components/ui/Avatar.tsx で import { useSuspenseAuthMe } from '@/hooks'
  // NG:   components/ui/Modal.tsx で import { useNavigate } from '@tanstack/react-router'
  // NG:   components/SubmitButton.tsx で import { useFormStatus } from 'react-dom' / import { useState } from 'react'
  // OK:   components/ui/Button.tsx で import type { ButtonHTMLAttributes } from 'react'
  const componentsBoundary = [
    ...backendFromFront,
    '@/hooks',
    '@/hooks/**',
    '@/lib',
    '@/lib/**',
    '@/features/**',
    ...pkgGlobs('@tanstack/react-query', '@tanstack/react-router', 'hono'),
  ]
  const componentsMessage =
    'components/ holds pure components only: props in, markup out. Data fetching, mutations, navigation and the API belong in features/; composition belongs in routes/.'
  const impureMessage =
    'components/ holds pure components only: the same props must render the same markup. Keep state, refs, context and form status in features/ and pass the result in as props.'
  const impureReactPaths: RestrictedPath[] = [
    {
      name: 'react',
      importNames: [
        'useState',
        'useReducer',
        'useRef',
        'useContext',
        'use',
        'useTransition',
        'useDeferredValue',
        'useActionState',
        'useOptimistic',
        'useSyncExternalStore',
        'useImperativeHandle',
        'Component',
        'PureComponent',
      ],
      message: impureMessage,
    },
    { name: 'react-dom', importNames: ['useFormStatus'], message: impureMessage },
  ]
  const componentsOverride = importBoundary(
    ['src/components/**'],
    componentsBoundary,
    componentsMessage,
    [routesTypesOnly, ...impureReactPaths],
  )
  // 目的: components/ui/ には単一責務の部品だけを置く。ui の部品を組み合わせたものは components/*.tsx に置く。
  // NG:   components/ui/SubmitButton.tsx で import { Button } from './Button'
  // OK:   components/SubmitButton.tsx で import { Button } from '@/components/ui/Button'
  const uiOverride = importBoundary(
    ['src/components/ui/**'],
    componentsBoundary,
    componentsMessage,
    [routesTypesOnly, ...impureReactPaths],
    [
      {
        group: ['@/components/**', './*'],
        message:
          'components/ui/ holds single-responsibility parts that do not use other components. Put a part that combines ui/ parts in components/*.tsx.',
      },
    ],
  )

  const lint: OxlintConfig = {
    plugins,
    jsPlugins: ['./lint/custom.js'],
    categories,
    ignorePatterns: [...baseIgnore, ...generated, ...extraIgnore, ...lintIgnore],
    rules,
    options: lintOptions,
    // 同じルールを書いた override は後ろのものが勝つ。順番に意味がある。
    overrides: [
      // 目的: RPC クライアント（hc）を作る場所を src/lib の 1 か所にする。
      // NG:   const client = hc<typeof api>('/')  // src/api や src/hooks の中で作る
      // OK:   import { client } from '@/lib'
      // backend 全体と hooks はこれだけ（層ごとの制限は次で上書きする）。
      { files: [`${backend}/**`, 'src/hooks/**'], rules: onlyHonoClientBan },
      ...layerOverrides,
      frontOverride,
      componentsOverride,
      uiOverride,
      // 目的: domain を純粋関数に保つ。今の時刻・乱数・UUID を domain の中で作らせない。
      // NG:   domain/token.ts で return input.exp < Date.now() / 1000
      // NG:   domain/media.ts で return `${prefix}/${crypto.randomUUID()}`
      // OK:   return input.exp < input.now  // 時刻は usecase / service で読んで渡す
      // import で持ち込むもの（db や createId）は、下の custom/domain-import-allowlist が止める。
      // 目的: domain の import を「zod と同じ domain のファイル」だけに絞る（許可した物以外はすべてダメ）。
      // NG:   import { createId } from '@paralleldrive/cuid2' / import { Effect } from 'effect' / import { db } from '@/api/infra'
      // OK:   import * as z from 'zod' / import { makePost } from './post'
      // 目的: domain で外の世界に触れさせない（fetch / console / タイマー / async）。モジュールの let は custom/no-let が止める。
      // NG:   console.log(post) / async function makePost() {}
      // OK:   export function isSameUser(input) { return input.userId === input.targetId }
      {
        files: [`${backend}/domain/**`],
        rules: {
          'custom/domain-import-allowlist': 'error',
          'custom/domain-no-nondeterminism': 'error',
          'custom/domain-no-side-effects': 'error',
          // 目的: domain の純粋関数には必ずテストを書かせる（入力と出力だけで確かめられる）。
          // NG:   domain/media.ts だけがある
          // OK:   domain/media.ts と domain/media.test.ts がある
          'custom/domain-require-test': 'error',
          // 目的: domain のファイルを「<関数名>Input と、それを受け取る関数」の組だけにする（Input 1 つに関数 1 つ）。
          //       値の検証と整形は、値が入ってくる境界（生成したスキーマ・service の応答スキーマ）で済ませる。
          // NG:   const EmailSchema = z.string().trim().toLowerCase().pipe(z.email())  // どの関数の Input でもない
          // NG:   email: EmailSchema.safeParse(input.email).data                        // domain の中で parse している
          // OK:   const MakeGithubProfileInput = z.object({ … }).readonly()
          //       export const makeGithubProfile = (input: z.infer<typeof MakeGithubProfileInput>) => …
          'custom/domain-input-function-pair': 'error',
        },
      },
      // 目的: 型アサーション（as / <T>）で型エラーを黙らせない。値は Zod で parse して型を付ける。as const は許す。
      // NG:   const user = body as User
      // OK:   const user = UserSchema.parse(body)
      // 目的: 戻り値の型は推論に任せる（型述語と、自分を呼ぶ関数だけ書いてよい）。
      // NG:   export function readPost(input: …): Effect.Effect<Post, NotFoundError>
      // OK:   export function readPost(input: …)
      {
        files: ['src/**'],
        rules: {
          // 組み込みのルール。assertionStyle: 'never' でも as const は許される
          'typescript/consistent-type-assertions': ['error', { assertionStyle: 'never' }],
          'custom/no-return-type': 'error',
        },
      },
      // 画面のフォームのスキーマは契約ではなく、生成ドキュメントにも出ないので、説明（.meta）は求めない。
      // 説明が要るときは TSDoc のコメントに書く。形のルール（schema-readonly など）はそのまま効く。
      // OK:   /** main.tsp の CreateUserRequest を写したもの */ const SignupFieldsSchema = z.object({ … }).readonly()
      {
        files: ['src/routes/**', 'src/features/**', 'src/components/**'],
        rules: {
          'custom/schema-meta': 'off',
          'custom/schema-property-meta': 'off',
          'custom/schema-example': 'off',
          'custom/schema-example-type': 'off',
          'custom/schema-example-shape': 'off',
        },
      },
      // 目的: 画面から API を fetch で直接呼ばせない。生成した hooks / 共有 client を通す。
      // NG:   const res = await fetch('/api/posts')
      // OK:   const { data } = usePosts({ query: { rows: 20 } })
      {
        files: ['src/routes/**', 'src/features/**', 'src/components/**'],
        rules: { 'custom/front-no-fetch': 'error' },
      },
      // 目的: backend で外部へ HTTP を出すのを service だけにする（DB や R2 と同じく、外の世界に触るのは service）。
      // NG:   usecases/linkPreview.ts で await fetch(url)
      // OK:   services/linkPreview.ts の readLinkPage で fetch する
      {
        files: [
          `${backend}/handlers/**`,
          `${backend}/usecases/**`,
          `${backend}/middleware/**`,
          `${backend}/lib/**`,
          `${backend}/index.ts`,
        ],
        rules: { 'custom/backend-fetch-in-services': 'error' },
      },
      // 目的: service の fetch に redirect: 'manual' と signal を必ず渡す（SSRF 対策とタイムアウト）。
      // NG:   await fetch(url)
      // OK:   await fetch(url, { signal, redirect: 'manual' })
      {
        files: [`${backend}/services/**`],
        rules: { 'custom/service-fetch-options': 'error' },
      },
      // 目的: 層の barrel の別名を、関数が実際にあるモジュールの名前にする。
      // NG:   import * as Services from '@/api/services' / AuthService.createFollow(...)
      // OK:   import * as UserService from '@/api/services' → UserService.createFollow(...)
      {
        files: [`${backend}/**`],
        rules: { 'custom/layer-namespace-alias': 'error' },
      },
      // 目的: 画面のアクセシビリティ。リンクの中にボタンを入れない。ホバーでだけ見える要素を作らない
      //       （タッチ端末にはホバーがなく、フォーカスで表示しても見えないまま）。
      // NG:   <Link><Button>…</Button></Link> / className="opacity-0 group-hover:opacity-100"
      // OK:   <Link className={…}>…</Link> / className="bg-gray-800/75 hover:bg-gray-700"（常に表示する）
      {
        files: ['src/routes/**', 'src/features/**', 'src/components/**'],
        rules: {
          // 目的: feature どうしで import し合わない。組み合わせるのは routes。
          // NG:   features/profile/ProfileView.tsx で import { FollowButton } from '@/features/users/components/FollowButton'
          // OK:   routes/_authenticated/profile.$username.tsx で ProfileView と FollowButton を並べる
          'custom/front-no-cross-feature': 'error',
          'custom/front-no-interactive-nesting': 'error',
          'custom/front-hover-only-visibility': 'error',
        },
      },
      // 目的: let と、配列をその場で書き換えるメソッドを使わせない。値は const と新しい値で作る。
      // NG:   let total = 0 / items.push(item) / items.sort(byDate)
      // OK:   const total = items.reduce(...) / [...items, item] / items.toSorted(byDate)
      {
        files: ['src/**'],
        rules: {
          'custom/no-let': 'error',
          'custom/no-array-mutation': 'error',
          // 目的: オブジェクトのプロパティを書き換えさせない（ref.current だけ許す）。
          // NG:   user.name = name.trim() / delete user.password
          // OK:   const next = { ...user, name: name.trim() }
          'custom/no-property-assignment': 'error',
          // 目的: 書き換えないつもりの値を、型でも書き換えられないようにする。
          // 定数表（モジュールの一番上の const）と、domain / usecases / services が返すリテラルに as const を付ける。
          // NG:   const sizes = { sm: 'h-8' } / return { authors, repostCounts }
          // OK:   const sizes = { sm: 'h-8' } as const / return { authors, repostCounts } as const
          'custom/require-as-const': 'error',
          // 目的: 三項演算子を入れ子にしない。分岐は名前を付けた const に分ける。
          // NG:   isPending ? <Spinner /> : isFollowing ? 'フォロー解除' : 'フォロー'
          // OK:   const label = isFollowing ? 'フォロー解除' : 'フォロー'
          //       isPending ? <Spinner /> : label
          'no-nested-ternary': 'error',
        },
      },
      // 目的: 返す正常系の JSON を、契約から生成したスキーマで検証させる（usecase の値は実行時に
      //       ずれうる）。異常系（problem）は定数から組み立てるので parse せず、as const で型チェックに任せる。
      //       problem を返すのは handler だけでなく、middleware（401）と api/index.ts（422・500）も同じ。
      // NG:   return c.json(post, 200) / c.json(NotFoundProblemSchema.parse({ … }), 404) / c.json({ … }, 404)
      // OK:   return c.json(PostSchema.parse(post), 200) / c.json({ … } as const, 404)
      {
        files: [`${backend}/handlers/**`, `${backend}/middleware/**`, `${backend}/index.ts`],
        rules: { 'custom/handler-response-parse': 'error' },
      },
      {
        files: [`${backend}/handlers/**`],
        rules: {
          // 目的: handler が呼ぶ usecase は 1 つまで。1 リクエスト = usecase 1 つ。
          // NG:   UserUseCase.readUser(...) と PostUseCase.readPosts(...) を 1 つの handler で呼ぶ
          // OK:   組み合わせは 1 つの usecase の中に書き、handler はその結果を HTTP に写すだけ
          'custom/handler-one-usecase': 'error',
          // 目的: handler の入力は契約のバリデーターを通った値だけを、1 つの形で受け取る。
          // NG:   const body = await c.req.json()  /  const { id } = c.req.valid('param')
          // OK:   const data = c.req.valid('param')
          'custom/handler-request-valid': 'error',
          // 目的: 失敗の振り分けを、返すステータスコードの小さい順に並べる（main.tsp のレスポンスと同じ順）。
          // NG:   Match.tag('DatabaseError', … 503), Match.tag('NotFoundError', … 404)
          // OK:   Match.tag('NotFoundError', … 404), Match.tag('DatabaseError', … 503)
          'custom/match-status-order': 'error',
        },
      },
      // 目的: backend の export 関数に TSDoc を書かせる。usecase / service は @param input.xxx と @returns、
      //       domain はさらに @example（入力と出力の例）まで。
      // NG:   export function makeCursor(input: …) { … }   // TSDoc なし
      // OK:   /** カーソルを作る。 @param input.sortAt - … @returns … @example … */
      {
        files: [
          `${backend}/handlers/**`,
          `${backend}/usecases/**`,
          `${backend}/services/**`,
          `${backend}/domain/**`,
          `${backend}/middleware/**`,
        ],
        rules: { 'custom/require-tsdoc': 'error' },
      },
      // 目的: handler と usecase の TSDoc に mermaid のシーケンス図を書かせる。1 リクエストの流れを図で読めるようにする。
      // NG:   /** 投稿を削除する。 */ export function deletePost(...)
      // OK:   /** 投稿を削除する。 ```mermaid sequenceDiagram ... ``` */
      {
        files: [`${backend}/handlers/**`, `${backend}/usecases/**`],
        rules: { 'custom/require-sequence-diagram': 'error' },
      },
      // 目的: 「値がない」を空文字で表さない（受け取った側が「空文字なら失敗するはず」に頼ることになる）。
      // NG:   createTotpSetup({ mfaToken: getCookie(c, 'mfa') ?? '' })
      // OK:   ミドルウェアで確かめて 401 にし、usecase には確かめ済みの値だけを渡す
      {
        files: [`${backend}/handlers/**`, `${backend}/usecases/**`, `${backend}/middleware/**`],
        rules: { 'custom/no-empty-string-fallback': 'error' },
      },
      // 目的: Effect を async / await と同じ読み方（Effect.fn の function* の中で yield* と if）で書かせる。
      //       つなぐ書き方（.pipe / Effect.flatMap / Effect.catchTag など）は使わせない。
      // NG:   Effect.succeed(key).pipe(Effect.tap((key) => upload(key)), Effect.tapError(() => cleanup()))
      // NG:   createUser(input).pipe(Effect.catchTag('UniqueConstraintError', () => Effect.fail(new ConflictError({ … }))))
      // OK:   const result = yield* Effect.result(upload(key)); if (Result.isFailure(result)) { … }
      {
        files: [`${backend}/usecases/**`, `${backend}/services/**`, `${backend}/middleware/**`],
        rules: { 'custom/effect-generator-style': 'error' },
      },
      // 目的: usecase のシーケンス図に書いた呼び出しを、実際のコードと合わせる（やめた呼び出しを図に残さない）。
      // NG:   図に `U->>S: readUserById` があるのに、関数の中で readUserById を呼んでいない
      // OK:   図の `->>` と `Note over` の先頭の関数名が、関数の中に出てくる
      {
        files: [`${backend}/usecases/**`],
        rules: { 'custom/sequence-diagram-calls': 'error' },
      },
      // 目的: service の TSDoc に mermaid の図を書かせる。DB を触るなら erDiagram（触るテーブル・カラム・キー）。
      // NG:   /** 投稿を全件読む。 */ export function readPosts(...) { … db.select() … }
      // OK:   /** 投稿を全件読む。 ```mermaid erDiagram ... ``` */
      // OK:   DB を触らない service（bcrypt・R2・JWT）は flowchart などでよい
      {
        files: [`${backend}/services/**`],
        rules: { 'custom/require-er-diagram': 'error' },
      },
      // 目的: usecase / service / domain の関数の形を 1 つにそろえる。export しない補助関数も同じ形にする。
      // NG:   export const parseCursor = (cursor: string) => …
      // NG:   const registerUser = Effect.fn('registerUser')(function* (profile: ReturnType<typeof makeProfile>) { … })
      // OK:   export const parseCursor = (input: z.infer<typeof ParseCursorInput>) => …  // ParseCursorInput は .readonly()
      {
        files: [`${backend}/usecases/**`, `${backend}/services/**`, `${backend}/domain/**`],
        rules: { 'custom/layer-function-shape': 'error' },
      },
      // 目的: service で DB を触るのは Effect.tryPromise の try の中だけ。DB の失敗に必ず名前を付ける。
      // NG:   return Effect.succeed(await db.select().from(posts))
      // OK:   return Effect.tryPromise({ try: () => db.select().from(posts), catch: (cause) => new DatabaseError({ cause }) })
      {
        files: [`${backend}/services/**`],
        rules: { 'custom/service-db-in-try': 'error' },
      },
      // 目的: E2E（Playwright）のテストとフックも test.describe の中に書く。
      //       unit は vitest/require-top-level-describe が見るが、Playwright の test.describe は認識しない。
      // NG:   test('壊れた本文は 422 になる', …)  // ファイルの直下
      // OK:   test.describe('入力の検証', () => { test('壊れた本文は 422 になる', …) })
      {
        files: ['e2e/**/*.spec.ts'],
        rules: { 'custom/e2e-test-in-describe': 'error' },
      },
      // 目的: Workers には process.env がないので、process を使わせない。
      // NG:   const secret = process.env.JWT_SECRET
      // OK:   import { env } from 'cloudflare:workers'
      //       const secret = env.JWT_SECRET
      {
        files: ['src/**'],
        rules: { 'no-restricted-globals': ['error', 'process'] },
      },
      // テストは層をまたいで import してよい。テスト内のスキーマに説明も要らない。
      // OK:   usecases/posts.test.ts で import { db } from '@/api/infra'
      // OK:   const Input = z.object({ id: z.string() })  // .meta() なし
      {
        files: ['**/*.test.ts', '**/*.test.tsx'],
        rules: {
          ...onlyHonoClientBan,
          'custom/schema-meta': 'off',
          'custom/schema-readonly': 'off',
          'custom/schema-property-meta': 'off',
          'custom/schema-example': 'off',
          'custom/schema-example-type': 'off',
          'custom/schema-example-shape': 'off',
        },
      },
      // errors/ では unicorn/throw-new-error を止める。このルールは「名前が Error で終わる関数を new なしで
      // 呼んでいる」と見て `Schema.TaggedError<Xxx>()` に new を足そうとするが、これは Error を作る呼び出しではなく
      // クラスを作る関数で、new を付けると型エラーになる（--fix で書き換わると壊れる）。
      // errors/ に置けるのは Schema.TaggedError のクラスだけ（custom/no-class）なので、ここだけ無効にする。
      // OK:   class NotFoundError extends Schema.TaggedError<NotFoundError>()('NotFoundError', { … }) {}
      {
        files: [`${backend}/errors/**`],
        rules: { 'unicorn/throw-new-error': 'off' },
      },
      // backend だけのルール（front は React コンポーネントが PascalCase、
      // TanStack Router の `throw redirect()` があるので対象外）。
      {
        files: [`${backend}/**`],
        rules: {
          // 目的: 関数の書き方を「変数に入れる式」にそろえる。usecase / service は Effect.fn(...) を入れた const、
          //       Effect を使わない domain も同じく const にアロー関数を入れる。function 宣言は使わない。
          // NG:   export function readRefreshDecision(input: …) { … }
          // OK:   export const readRefreshDecision = (input: …) => { … }
          // OK:   export const readMe = Effect.fn('readMe')(function* (input: …) { … })  // function* は式なのでよい
          'func-style': ['error', 'expression'],
          // 目的: 署名・検証・暗号化・ハッシュを Web Crypto で手書きさせない。JWT / JWE は jose、ハッシュは Hono のヘルパーを使う。
          //       Workers には process.env もないので、process もここで止める（src/** の設定を上書きするので入れ直す）。
          // NG:   crypto.subtle.sign('Ed25519', key, new TextEncoder().encode(input))
          // OK:   new SignJWT(claims).setProtectedHeader({ alg: 'EdDSA', typ, kid }).sign(key)（jose）/ sha256(verifier)（hono/utils/crypto）
          // OK:   crypto.getRandomValues(new Uint8Array(32))  // 乱数は jose にも Hono にも用意がない
          'no-restricted-globals': [
            'error',
            'process',
            { name: 'TextEncoder', message: honoCryptoMessage },
            { name: 'TextDecoder', message: honoCryptoMessage },
          ],
          'no-restricted-properties': [
            'error',
            ...restrictedProperties,
            { object: 'crypto', property: 'subtle', message: honoCryptoMessage },
          ],
          // 目的: スキーマ以外の関数名・変数名を camelCase にそろえる（定数は UPPER_SNAKE 可）。
          // NG:   function CreateUser() {}
          // OK:   function createUser() {}
          'custom/logic-camel-case': 'error',
          // 目的: backend では throw させない。失敗は yield* で型に出し、handler の Match.exhaustive で扱わせる。
          // NG:   if (!post) throw new NotFoundError({ message: '投稿が見つかりません' })
          // OK:   if (!post) return yield* new NotFoundError({ message: '投稿が見つかりません' })
          'custom/no-throw': 'error',
          // 目的: 失敗の上げ方を 1 つにそろえる。必ず return を付け、ジェネレーターの中では Effect.fail で包まない。
          // NG:   yield* new NotFoundError({ … })  // return がない / return yield* Effect.fail(new NotFoundError({ … }))
          // OK:   return yield* new NotFoundError({ message: '投稿が見つかりません' })
          'custom/effect-return-error': 'error',
          // 目的: Effect を返す関数を Effect.fn('<関数名>')(function* …) で書かせる（Effect の LLMS.md の Using Effect.fn）。
          //       usecases / services の export 関数は必ずこの形。追加の処理は .pipe ではなく引数で渡す。
          // NG:   export function readPost(input: …) { return Effect.gen(function* () { … }) }
          // NG:   Effect.fn('readPost')(function* (input: …) { … }).pipe(Effect.annotateLogs(…))
          // OK:   export const readPost = Effect.fn('readPost')(function* (input: …) { … }, Effect.annotateLogs(…))
          'custom/effect-fn': 'error',
          // 目的: 決まった値（定数）をスキーマで parse しない。そのまま書き、共有するなら @/api/constants に置く。
          // NG:   const ACCESS_TOKEN_MAX_AGE = SecondsSchema.parse(60 * 5)
          // OK:   export const ACCESS_TOKEN_MAX_AGE = 60 * 5
          'custom/no-parse-literal': 'error',
          // 目的: backend で try / catch を書かせない。失敗は Effect.tryPromise で名前を付ける。
          // NG:   try { await db.insert(posts).values(row) } catch (error) { ... }
          // OK:   Effect.tryPromise({ try: () => db.insert(posts).values(row), catch: (cause) => new DatabaseError({ cause }) })
          'custom/no-try-catch': 'error',
          // 目的: Effect を実行するのは HTTP との境目（handlers / middleware / api/index.ts）だけ。
          // NG:   usecases/posts.ts で await Effect.runPromise(PostService.readPost(...))
          // OK:   usecases/posts.ts で yield* PostService.readPost(...)
          'custom/effect-run-at-edge': 'error',
          // 目的: 失敗の振り分けは Match.exhaustive で終える。Match.orElse の「その他」を作らせない。
          // NG:   Match.value(error).pipe(Match.tag('NotFoundError', ...), Match.orElse(() => ...))
          // OK:   Match.value(error).pipe(Match.tag('NotFoundError', ...), ..., Match.exhaustive)
          'custom/match-exhaustive': 'error',
          // 目的: backend にクラスを持ち込ませない。置けるのは errors/ の Schema.TaggedError だけ
          //       （クラス名・型引数・タグは同じ名前にする）。
          // NG:   class UserRepository { ... }
          // OK:   class NotFoundError extends Schema.TaggedError<NotFoundError>()('NotFoundError', { message: Schema.String }) {}
          'custom/no-class': 'error',
          // 目的: 失敗を黙って飲み込ませない。Effect.catch で消すならログを出すか、別の失敗にする。Effect.ignore は禁止。
          // NG:   deleteBucket({ key }).pipe(Effect.catch(() => Effect.void))
          // OK:   deleteBucket({ key }).pipe(Effect.catch((error) => Effect.logError('r2 delete failed', error.cause)))
          'custom/catch-must-log': 'error',
        },
      },
    ],
  }

  const fmt: OxfmtConfig = {
    ignorePatterns: [
      '**/node_modules/**',
      '**/dist/**',
      '**/.cloudflare/**',
      'migrations/**',
      'api.md',
      // 生成物（src/routeTree.gen.ts など）。dev / build のたびに作り直されるので、整形しない。
      '**/*.gen.ts',
      ...generated,
      ...extraIgnore,
    ],
    printWidth: 100,
    singleQuote: true,
    semi: false,
    sortPackageJson: true,
    sortImports: {},
    // Tailwind のクラス名を並べ替える。cn('...') などの中も対象にする。
    ...(options.tailwind
      ? {
          sortTailwindcss: {
            stylesheet: options.stylesheet ?? './src/style.css',
            functions: ['cn', 'clsx', 'cva', 'twMerge'],
          },
        }
      : {}),
  }

  return {
    lint,
    fmt,
    // コミット時は変更したファイルだけ check --fix する。
    staged: { '*.{js,ts,tsx}': 'vp check --fix' },
  }
}
