import Bowser from 'bowser'

type ReadUserAgentInput = {
  /** ログインしたときの User-Agent。送ってこなければ null */
  readonly userAgent: string | null
}

/**
 * User-Agent から、ブラウザと OS の名前を読み取る。DB にはアクセスしない。
 *
 * User-Agent はブラウザが自分で名乗るもので、偽れる。持ち主が端末を見分ける目安にだけ使い、認証の判断
 * には使わない。
 *
 * @returns `browser` と `os`。分からないものは undefined
 */
export function readUserAgent(input: ReadUserAgentInput) {
  // bowser は、空の文字列を受け取ると例外を投げる。
  if (input.userAgent === null || input.userAgent === '') {
    return { browser: undefined, os: undefined }
  }
  const { browser, os } = Bowser.parse(input.userAgent)
  // 知らないブラウザの名前は、空の文字列で返ってくる。
  return { browser: browser.name === '' ? undefined : browser.name, os: os.name }
}
