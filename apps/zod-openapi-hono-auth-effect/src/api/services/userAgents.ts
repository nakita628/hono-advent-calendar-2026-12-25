import Bowser from 'bowser'
import { Effect } from 'effect'
import * as z from 'zod'

const ReadUserAgentInput = z
  .object({
    userAgent: z.string().nullable().meta({
      description: 'ログインしたときの User-Agent。送ってこなければ null',
      example:
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36',
    }),
  })
  .readonly()
  .meta({ description: 'User-Agent からブラウザと OS の名前を読み取るための入力' })

/**
 * User-Agent から、ブラウザと OS の名前を読み取る。DB にはアクセスしない。
 *
 * User-Agent はブラウザが自分で名乗るもので、偽れる。持ち主が端末を見分ける目安にだけ使い、認証の判断
 * には使わない。
 *
 * ```mermaid
 * flowchart LR
 *   A[userAgent] --> N{null か空文字列か}
 *   N -- はい --> U["browser も os も undefined"]
 *   N -- いいえ --> P[Bowser.parse] --> R["browser, os（分からないものは undefined）"]
 * ```
 *
 * @param input.userAgent - ログインしたときの User-Agent。送ってこなければ null
 * @returns `browser` と `os`。分からないものは undefined
 */
export const readUserAgent = Effect.fn('readUserAgent')(
  (input: z.infer<typeof ReadUserAgentInput>) =>
    Effect.sync(() => {
      // bowser は、空の文字列を受け取ると例外を投げる。
      if (input.userAgent === null || input.userAgent === '') {
        return { browser: undefined, os: undefined } as const
      }
      const { browser, os } = Bowser.parse(input.userAgent)
      // 知らないブラウザの名前は、空の文字列で返ってくる。
      return { browser: browser.name === '' ? undefined : browser.name, os: os.name } as const
    }),
)
