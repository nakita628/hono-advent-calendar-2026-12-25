import { useQueryClient } from '@tanstack/react-query'
import { DetailedError } from 'hono/client'
import { useForm } from 'react-hook-form'
import { renderSVG } from 'uqr'

import { Alert } from '@/components/alert'
import { Button, ButtonLink } from '@/components/button'
import { Section } from '@/components/section'
import { TextField } from '@/components/text-field'
import { getMeKey, usePutMeTotp } from '@/hooks'

/**
 * 始まった 2 段階認証の設定。認証アプリに入れる秘密を見せ、アプリのコードで確かめる。
 *
 * 秘密は、鍵 URI からここで描く QR コードと、手で入力するキーの 2 通りで見せる。認証アプリの
 * コードが通って初めて有効になり、応答でリカバリーコードが届く。サーバーはハッシュしか
 * 持たないので、見せるのはこの 1 回だけ。
 */
export function TotpSetup(props: {
  readonly secret: string
  readonly uri: string
  readonly onClose: () => void
}) {
  const queryClient = useQueryClient()
  const { register, handleSubmit } = useForm({ defaultValues: { code: '' } })
  const confirm = usePutMeTotp({
    mutation: { onSuccess: () => queryClient.invalidateQueries({ queryKey: getMeKey() }) },
  })
  const status: unknown =
    confirm.error instanceof DetailedError ? confirm.error.statusCode : undefined

  if (confirm.data !== undefined) {
    return (
      <Section title="リカバリーコード">
        <p className="text-sm text-text-muted">
          2
          段階認証を有効にしました。スマートフォンが手元に無いときは、認証アプリのコードの代わりに、このコードでログインできます。1
          つにつき 1 回だけ使えます。表示するのは今だけなので、安全な場所に保管してください。
        </p>
        <ul aria-label="リカバリーコード" className="flex flex-col gap-1 text-center font-mono">
          {confirm.data.recoveryCodes.map((code) => (
            <li key={code}>{code}</li>
          ))}
        </ul>
        <ButtonLink
          size="small"
          href={`data:text/plain;charset=utf-8,${encodeURIComponent(`${confirm.data.recoveryCodes.join('\n')}\n`)}`}
          download="recovery-codes.txt"
        >
          ダウンロード
        </ButtonLink>
        <Button onClick={props.onClose}>コードを保管しました</Button>
      </Section>
    )
  }

  return (
    <Section title="2 段階認証の設定">
      <p className="text-sm text-text-muted">
        認証アプリ（Google Authenticator や 1Password など）で QR コードを読み取ってください。
      </p>
      {/* `border` はコードの周りの明るい余白で、単位はモジュール。規格は 4 を求めていて、暗い色の
          カードの上では、ほかに明るい部分が無い。 */}
      <img
        src={`data:image/svg+xml;utf8,${encodeURIComponent(renderSVG(props.uri, { border: 4 }))}`}
        alt="認証アプリで読み取る QR コード"
        className="h-auto w-54 max-w-full self-center rounded-sm"
      />
      <p className="text-sm text-text-muted">
        読み取れないときは、このキーを認証アプリに入力してください。
      </p>
      <code
        aria-label="セットアップキー"
        className="rounded-sm bg-surface-hover p-2 text-center font-mono text-sm wrap-anywhere"
      >
        {props.secret}
      </code>
      <form
        onSubmit={(event) => {
          void handleSubmit((json) => {
            confirm.mutate({ json })
          })(event)
        }}
        className="flex flex-col gap-3"
      >
        <TextField
          {...register('code')}
          label="認証アプリに表示された 6 桁のコード"
          required
          inputMode="numeric"
          pattern="[0-9]{6}"
          maxLength={6}
          autoComplete="one-time-code"
        />
        {confirm.isError && (
          <Alert>
            {status === 403 && 'コードが違います。'}
            {status === 409 && '設定の期限が切れました。もう一度始めてください。'}
            {status !== 403 &&
              status !== 409 &&
              '有効にできませんでした。コードを確認してください。'}
          </Alert>
        )}
        <Button type="submit" disabled={confirm.isPending}>
          有効にする
        </Button>
      </form>
      <Button variant="link" size="small" onClick={props.onClose}>
        キャンセル
      </Button>
    </Section>
  )
}
