import { useQueryClient } from '@tanstack/react-query'
import { DetailedError } from 'hono/client'
import { useForm } from 'react-hook-form'
import { renderSVG } from 'uqr'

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
      <section className="flex flex-col gap-3 rounded border border-gray-300 p-4">
        <h2 className="font-bold">リカバリーコード</h2>
        <p className="text-sm text-gray-600">
          2
          段階認証を有効にしました。スマートフォンが手元に無いときは、認証アプリのコードの代わりに、このコードでログインできます。1
          つにつき 1 回だけ使えます。表示するのは今だけなので、安全な場所に保管してください。
        </p>
        <ul aria-label="リカバリーコード" className="flex flex-col gap-1 text-center font-mono">
          {confirm.data.recoveryCodes.map((code) => (
            <li key={code}>{code}</li>
          ))}
        </ul>
        <a
          href={`data:text/plain;charset=utf-8,${encodeURIComponent(`${confirm.data.recoveryCodes.join('\n')}\n`)}`}
          download="recovery-codes.txt"
          className="rounded border border-gray-300 px-4 py-2 text-center text-sm"
        >
          ダウンロード
        </a>
        <button
          type="button"
          onClick={props.onClose}
          className="rounded bg-orange-500 px-4 py-2 font-bold text-white disabled:opacity-50"
        >
          コードを保管しました
        </button>
      </section>
    )
  }

  return (
    <section className="flex flex-col gap-3 rounded border border-gray-300 p-4">
      <h2 className="font-bold">2 段階認証の設定</h2>
      <p className="text-sm text-gray-600">
        認証アプリ（Google Authenticator や 1Password など）で QR コードを読み取ってください。
      </p>
      <img
        src={`data:image/svg+xml;utf8,${encodeURIComponent(renderSVG(props.uri))}`}
        alt="認証アプリで読み取る QR コード"
        className="mx-auto h-48 w-48"
      />
      <p className="text-sm text-gray-600">
        読み取れないときは、このキーを認証アプリに入力してください。
      </p>
      <code
        aria-label="セットアップキー"
        className="rounded bg-gray-100 p-2 text-center text-sm break-all"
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
          <p role="alert" className="text-sm text-red-600">
            {status === 403 && 'コードが違います。'}
            {status === 409 && '設定の期限が切れました。もう一度始めてください。'}
            {status !== 403 &&
              status !== 409 &&
              '有効にできませんでした。コードを確認してください。'}
          </p>
        )}
        <button
          type="submit"
          disabled={confirm.isPending}
          className="rounded bg-orange-500 px-4 py-2 font-bold text-white disabled:opacity-50"
        >
          有効にする
        </button>
      </form>
      <button type="button" onClick={props.onClose} className="text-sm text-orange-600 underline">
        キャンセル
      </button>
    </section>
  )
}
