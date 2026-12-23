// この API が送るメール。どれもサーバーの値（サイトの origin と、サーバーが発行したトークン）
// だけで作る。訪問者が入力したものは、名前でさえメールに入れない。
//
// トークンはリンクのフラグメント（`#token=...`）に入れる。ブラウザはフラグメントをサーバーに
// 送らないので、トークンはアクセスログにも `Referer` ヘッダーにも残らない。ページが読み取り、
// リクエストの本文で送る。

type MakeEmailVerificationMailInput = {
  /** リンク先のサイトの origin */
  readonly origin: string
  /** リンクのトークン（256 ビットの乱数の 16 進） */
  readonly token: string
  /** リンクが使える時間（秒） */
  readonly maxAge: number
}

/**
 * 登録を始めるメールを作る。名前とパスワードを決めるページへのリンクが入る。リンクを開ける
 * ことが、アドレスの確認になる。
 *
 * @returns メールの `subject`・`text`・`html`
 */
export function makeEmailVerificationMail(input: MakeEmailVerificationMailInput) {
  // URL のパーサーが、属性を終わらせたりタグを始めたりする文字（`"`・`<`・`>`）をパーセント
  // エンコードする。
  const link = new URL(`/signup#token=${input.token}`, input.origin).href
  const hours = Math.round(input.maxAge / 3600)
  return {
    subject: '登録を完了してください',
    text: `次のリンクを開いて、登録を完了してください。\n\n${link}\n\nリンクの有効期限は ${hours} 時間です。心当たりがない場合は、このメールを無視してください。リンクを開かないかぎり、アカウントは作られません。\n`,
    html: `<p>次のリンクを開いて、登録を完了してください。</p><p><a href="${link}">${link}</a></p><p>リンクの有効期限は ${hours} 時間です。心当たりがない場合は、このメールを無視してください。リンクを開かないかぎり、アカウントは作られません。</p>`,
  }
}

type MakeRegisteredNoticeMailInput = {
  /** リンク先のサイトの origin */
  readonly origin: string
}

/**
 * すでにアカウントがあるアドレスで登録を始めようとしたときのメールを作る。アドレスを受け取った
 * ページはどちらの場合も同じ応答を返すので、アドレスの持ち主がそれを知るのはこのメールから。
 * トークンは入らない。
 *
 * @returns メールの `subject`・`text`・`html`
 */
export function makeRegisteredNoticeMail(input: MakeRegisteredNoticeMailInput) {
  const login = new URL('/', input.origin).href
  const reset = new URL('/forgot-password', input.origin).href
  return {
    subject: 'すでにアカウントがあります',
    text: `このメールアドレスで登録の申し込みがありましたが、すでにアカウントがあります。\n\nご自身で申し込んだ場合は、こちらからログインしてください。\n${login}\n\nパスワードを忘れた場合は、こちらから再設定できます。\n${reset}\n\n心当たりがない場合は、このメールを無視してください。何も変わっていません。\n`,
    html: `<p>このメールアドレスで登録の申し込みがありましたが、すでにアカウントがあります。</p><p>ご自身で申し込んだ場合は、こちらからログインしてください。<br><a href="${login}">${login}</a></p><p>パスワードを忘れた場合は、こちらから再設定できます。<br><a href="${reset}">${reset}</a></p><p>心当たりがない場合は、このメールを無視してください。何も変わっていません。</p>`,
  }
}

type MakePasswordResetMailInput = {
  /** リンク先のサイトの origin */
  readonly origin: string
  /** リンクのトークン（256 ビットの乱数の 16 進） */
  readonly token: string
  /** リンクが使える時間（秒） */
  readonly maxAge: number
}

/**
 * パスワード再設定のメールを作る。新しいパスワードを決めるページへのリンクが入る。
 *
 * @returns メールの `subject`・`text`・`html`
 */
export function makePasswordResetMail(input: MakePasswordResetMailInput) {
  // URL のパーサーが、属性を終わらせたりタグを始めたりする文字（`"`・`<`・`>`）をパーセント
  // エンコードする。
  const link = new URL(`/reset-password#token=${input.token}`, input.origin).href
  const minutes = Math.round(input.maxAge / 60)
  return {
    subject: 'パスワードの再設定',
    text: `次のリンクを開いて、新しいパスワードを設定してください。\n\n${link}\n\nリンクが使えるのは 1 回だけで、有効期限は ${minutes} 分です。心当たりがない場合は、このメールを無視してください。パスワードは変わりません。\n`,
    html: `<p>次のリンクを開いて、新しいパスワードを設定してください。</p><p><a href="${link}">${link}</a></p><p>リンクが使えるのは 1 回だけで、有効期限は ${minutes} 分です。心当たりがない場合は、このメールを無視してください。パスワードは変わりません。</p>`,
  }
}

type MakePasswordChangedMailInput = {
  /** リンク先のサイトの origin */
  readonly origin: string
}

/**
 * パスワードが変更されたことを知らせるメールを作る。再設定のたびにアカウントの持ち主へ送るので、
 * ほかの人による再設定に気付ける。
 *
 * @returns メールの `subject`・`text`・`html`
 */
export function makePasswordChangedMail(input: MakePasswordChangedMailInput) {
  const reset = new URL('/forgot-password', input.origin).href
  return {
    subject: 'パスワードが変更されました',
    text: `アカウントのパスワードが変更され、すべての端末からログアウトしました。\n\n心当たりがない場合は、すぐに新しいパスワードを設定してください。\n${reset}\n`,
    html: `<p>アカウントのパスワードが変更され、すべての端末からログアウトしました。</p><p>心当たりがない場合は、すぐに新しいパスワードを設定してください。<br><a href="${reset}">${reset}</a></p>`,
  }
}
