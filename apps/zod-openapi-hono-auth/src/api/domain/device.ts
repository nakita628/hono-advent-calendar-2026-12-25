type MakeDeviceNameInput = {
  /** ブラウザの名前。分からなければ undefined */
  readonly browser: string | undefined
  /** OS の名前。分からなければ undefined */
  readonly os: string | undefined
}

/**
 * ログイン中の端末の名前を作る。持ち主が一覧の中で見分けるためのもの。
 *
 * @returns `Chrome（macOS）` のような名前。OS が分からなければブラウザだけ、ブラウザも分からなければ
 *   「不明な端末」
 */
export function makeDeviceName(input: MakeDeviceNameInput) {
  if (input.browser === undefined) return '不明な端末'
  return input.os === undefined ? input.browser : `${input.browser}（${input.os}）`
}
