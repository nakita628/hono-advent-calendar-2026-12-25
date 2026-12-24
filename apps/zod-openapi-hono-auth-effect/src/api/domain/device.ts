import * as z from 'zod'

const MakeDeviceNameInput = z
  .object({
    browser: z
      .string()
      .optional()
      .meta({ description: 'ブラウザの名前。分からなければ undefined', example: 'Chrome' }),
    os: z
      .string()
      .optional()
      .meta({ description: 'OS の名前。分からなければ undefined', example: 'macOS' }),
  })
  .readonly()
  .meta({ description: 'ログイン中の端末の名前を作るための入力' })

/**
 * ログイン中の端末の名前を作る。持ち主が一覧の中で見分けるためのもの。
 *
 * @param input.browser - ブラウザの名前。分からなければ undefined
 * @param input.os - OS の名前。分からなければ undefined
 * @returns `Chrome（macOS）` のような名前。OS が分からなければブラウザだけ、ブラウザも分からなければ
 * 「不明な端末」
 * @example
 * makeDeviceName({ browser: 'Chrome', os: 'macOS' })
 * // => 'Chrome（macOS）'
 */
export const makeDeviceName = (input: z.infer<typeof MakeDeviceNameInput>) => {
  if (input.browser === undefined) return '不明な端末'
  return input.os === undefined ? input.browser : `${input.browser}（${input.os}）`
}
