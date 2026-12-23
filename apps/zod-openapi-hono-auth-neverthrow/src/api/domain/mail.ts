import * as z from 'zod'

// この API が送るメール。どれもサーバーの値（サイトの origin と、サーバーが発行したトークン）だけで
// 作る。訪問者が入力したものは、名前でさえメールに入れない。
//
// トークンはリンクのフラグメント（`#token=...`）に入れる。ブラウザはフラグメントをサーバーに
// 送らないので、トークンはアクセスログにも `Referer` ヘッダーにも残らない。ページが読み取り、
// リクエストの本文で送る。

const MakeEmailVerificationMailInput = z
  .object({
    origin: z.string().meta({
      description: 'リンク先のサイトの origin',
      example: 'http://localhost:8787',
    }),
    token: z.string().meta({
      description: 'リンクのトークン（256 ビットの乱数の 16 進）',
      example: '3e7b1d9f5a2c8e4b6d0f1a3c5e7b9d2f4a6c8e0b1d3f5a7c9e2b4d6f8a0c1e3b',
    }),
    maxAge: z.number().meta({ description: 'リンクが使える時間（秒）', example: 86400 }),
  })
  .readonly()
  .meta({ description: '登録を始めるメールを作るための入力' })

/**
 * 登録を始めるメールを作る。名前とパスワードを決めるページへのリンクが入る。リンクを開けることが、
 * アドレスの確認になる。
 *
 * @param input.origin - リンク先のサイトの origin
 * @param input.token - リンクのトークン（256 ビットの乱数の 16 進）
 * @param input.maxAge - リンクが使える時間（秒）
 * @returns メールの `subject`・`text`・`html`
 * @example
 * makeEmailVerificationMail({ origin: 'http://localhost:8787', token: '3e7b1d9f', maxAge: 86400 })
 * // => { subject: '登録を完了してください', text: '... http://localhost:8787/signup#token=3e7b1d9f ... 24 時間 ...', html: '...' }
 */
export const makeEmailVerificationMail = (
  input: z.infer<typeof MakeEmailVerificationMailInput>,
) => {
  // URL のパーサーが、属性を終わらせたりタグを始めたりする文字（`"`・`<`・`>`）を
  // パーセントエンコードする。
  const link = new URL(`/signup#token=${input.token}`, input.origin).href
  const hours = Math.round(input.maxAge / 3600)
  return {
    subject: '登録を完了してください',
    text: `次のリンクを開いて、登録を完了してください。\n\n${link}\n\nリンクの有効期限は ${hours} 時間です。心当たりがない場合は、このメールを無視してください。リンクを開かないかぎり、アカウントは作られません。\n`,
    html: `<p>次のリンクを開いて、登録を完了してください。</p><p><a href="${link}">${link}</a></p><p>リンクの有効期限は ${hours} 時間です。心当たりがない場合は、このメールを無視してください。リンクを開かないかぎり、アカウントは作られません。</p>`,
  } as const
}

const MakeRegisteredNoticeMailInput = z
  .object({
    origin: z.string().meta({
      description: 'リンク先のサイトの origin',
      example: 'http://localhost:8787',
    }),
  })
  .readonly()
  .meta({ description: '登録済みのアドレスに送るメールを作るための入力' })

/**
 * すでにアカウントがあるアドレスで登録を始めようとしたときのメールを作る。アドレスを受け取った
 * ページはどちらの場合も同じ応答を返すので、アドレスの持ち主がそれを知るのはこのメールから。
 * トークンは入らない。
 *
 * @param input.origin - リンク先のサイトの origin
 * @returns メールの `subject`・`text`・`html`
 * @example
 * makeRegisteredNoticeMail({ origin: 'http://localhost:8787' })
 * // => { subject: 'すでにアカウントがあります', text: '... http://localhost:8787/ ... http://localhost:8787/forgot-password ...', html: '...' }
 */
export const makeRegisteredNoticeMail = (input: z.infer<typeof MakeRegisteredNoticeMailInput>) => {
  const login = new URL('/', input.origin).href
  const reset = new URL('/forgot-password', input.origin).href
  return {
    subject: 'すでにアカウントがあります',
    text: `このメールアドレスで登録の申し込みがありましたが、すでにアカウントがあります。\n\nご自身で申し込んだ場合は、こちらからログインしてください。\n${login}\n\nパスワードを忘れた場合は、こちらから再設定できます。\n${reset}\n\n心当たりがない場合は、このメールを無視してください。何も変わっていません。\n`,
    html: `<p>このメールアドレスで登録の申し込みがありましたが、すでにアカウントがあります。</p><p>ご自身で申し込んだ場合は、こちらからログインしてください。<br><a href="${login}">${login}</a></p><p>パスワードを忘れた場合は、こちらから再設定できます。<br><a href="${reset}">${reset}</a></p><p>心当たりがない場合は、このメールを無視してください。何も変わっていません。</p>`,
  } as const
}

const MakePasswordResetMailInput = z
  .object({
    origin: z.string().meta({
      description: 'リンク先のサイトの origin',
      example: 'http://localhost:8787',
    }),
    token: z.string().meta({
      description: 'リンクのトークン（256 ビットの乱数の 16 進）',
      example: '9d2f4a6c8e0b1d3f5a7c9e2b4d6f8a0c1e3b3e7b1d9f5a2c8e4b6d0f1a3c5e7b',
    }),
    maxAge: z.number().meta({ description: 'リンクが使える時間（秒）', example: 1800 }),
  })
  .readonly()
  .meta({ description: 'パスワード再設定のメールを作るための入力' })

/**
 * パスワード再設定のメールを作る。新しいパスワードを決めるページへのリンクが入る。
 *
 * @param input.origin - リンク先のサイトの origin
 * @param input.token - リンクのトークン（256 ビットの乱数の 16 進）
 * @param input.maxAge - リンクが使える時間（秒）
 * @returns メールの `subject`・`text`・`html`
 * @example
 * makePasswordResetMail({ origin: 'http://localhost:8787', token: '9d2f4a6c', maxAge: 1800 })
 * // => { subject: 'パスワードの再設定', text: '... http://localhost:8787/reset-password#token=9d2f4a6c ... 30 分 ...', html: '...' }
 */
export const makePasswordResetMail = (input: z.infer<typeof MakePasswordResetMailInput>) => {
  // URL のパーサーが、属性を終わらせたりタグを始めたりする文字（`"`・`<`・`>`）を
  // パーセントエンコードする。
  const link = new URL(`/reset-password#token=${input.token}`, input.origin).href
  const minutes = Math.round(input.maxAge / 60)
  return {
    subject: 'パスワードの再設定',
    text: `次のリンクを開いて、新しいパスワードを設定してください。\n\n${link}\n\nリンクが使えるのは 1 回だけで、有効期限は ${minutes} 分です。心当たりがない場合は、このメールを無視してください。パスワードは変わりません。\n`,
    html: `<p>次のリンクを開いて、新しいパスワードを設定してください。</p><p><a href="${link}">${link}</a></p><p>リンクが使えるのは 1 回だけで、有効期限は ${minutes} 分です。心当たりがない場合は、このメールを無視してください。パスワードは変わりません。</p>`,
  } as const
}

const MakePasswordChangedMailInput = z
  .object({
    origin: z.string().meta({
      description: 'リンク先のサイトの origin',
      example: 'http://localhost:8787',
    }),
  })
  .readonly()
  .meta({ description: 'パスワードが変わったことを知らせるメールを作るための入力' })

/**
 * パスワードが変更されたことを知らせるメールを作る。再設定のたびにアカウントの持ち主へ送るので、
 * ほかの人による再設定に気付ける。
 *
 * @param input.origin - リンク先のサイトの origin
 * @returns メールの `subject`・`text`・`html`
 * @example
 * makePasswordChangedMail({ origin: 'http://localhost:8787' })
 * // => { subject: 'パスワードが変更されました', text: '... http://localhost:8787/forgot-password ...', html: '...' }
 */
export const makePasswordChangedMail = (input: z.infer<typeof MakePasswordChangedMailInput>) => {
  const reset = new URL('/forgot-password', input.origin).href
  return {
    subject: 'パスワードが変更されました',
    text: `アカウントのパスワードが変更され、すべての端末からログアウトしました。\n\n心当たりがない場合は、すぐに新しいパスワードを設定してください。\n${reset}\n`,
    html: `<p>アカウントのパスワードが変更され、すべての端末からログアウトしました。</p><p>心当たりがない場合は、すぐに新しいパスワードを設定してください。<br><a href="${reset}">${reset}</a></p>`,
  } as const
}
