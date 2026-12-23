import { useQueryClient } from '@tanstack/react-query'
import { DetailedError } from 'hono/client'
import { useState } from 'react'
import { css } from 'styled-system/css'
import { renderSVG } from 'uqr'

import { Button, LinkButton } from '@/components/button'
import { Section } from '@/components/section'
import { TextField } from '@/components/text-field'
import { getMeKey, usePutMeTotp } from '@/hooks'

type TotpSetupProps = {
  /** 認証アプリに手で入力する秘密（base32） */
  readonly secret: string
  /** QR コードにする鍵 URI（`otpauth://totp/...`） */
  readonly uri: string
  /** 設定を閉じるときに呼ばれる */
  readonly onClose: () => void
}

/**
 * 始まった 2 段階認証の設定。認証アプリに入れる秘密を見せ、アプリのコードで確かめる。
 *
 * 秘密は、鍵 URI からここで描く QR コードと、手で入力するキーの 2 通りで見せる。外部の QR コードの
 * サービスには渡さない。認証アプリのコードが通って初めて有効になり、応答でリカバリーコードが
 * 届く。サーバーはハッシュしか持たないので、見せるのはこの 1 回だけ。
 */
export function TotpSetup(props: TotpSetupProps) {
  const queryClient = useQueryClient()
  const [code, setCode] = useState('')
  const confirm = usePutMeTotp({
    mutation: { onSuccess: () => queryClient.invalidateQueries({ queryKey: getMeKey() }) },
  })
  const status: unknown =
    confirm.error instanceof DetailedError ? confirm.error.statusCode : undefined

  if (confirm.data !== undefined) {
    return (
      <Section title="リカバリーコード">
        <p className={css({ fontSize: 'sm', color: 'gray.600' })}>
          2
          段階認証を有効にしました。スマートフォンが手元に無いときは、認証アプリのコードの代わりに、このコードでログインできます。1
          つにつき 1 回だけ使えます。表示するのは今だけなので、安全な場所に保管してください。
        </p>
        <ul
          aria-label="リカバリーコード"
          className={css({
            display: 'flex',
            flexDirection: 'column',
            gap: '1',
            textAlign: 'center',
            fontFamily: 'mono',
          })}
        >
          {confirm.data.recoveryCodes.map((recoveryCode) => (
            <li key={recoveryCode}>{recoveryCode}</li>
          ))}
        </ul>
        <LinkButton
          href={`data:text/plain;charset=utf-8,${encodeURIComponent(`${confirm.data.recoveryCodes.join('\n')}\n`)}`}
          download="recovery-codes.txt"
        >
          ダウンロード
        </LinkButton>
        <Button onClick={props.onClose}>コードを保管しました</Button>
      </Section>
    )
  }

  return (
    <Section title="2 段階認証の設定">
      <p className={css({ fontSize: 'sm', color: 'gray.600' })}>
        認証アプリ（Google Authenticator や 1Password など）で QR コードを読み取ってください。
      </p>
      <img
        src={`data:image/svg+xml;utf8,${encodeURIComponent(renderSVG(props.uri))}`}
        alt="認証アプリで読み取る QR コード"
        className={css({ mx: 'auto', w: '48', h: '48' })}
      />
      <p className={css({ fontSize: 'sm', color: 'gray.600' })}>
        読み取れないときは、このキーを認証アプリに入力してください。
      </p>
      <code
        aria-label="セットアップキー"
        className={css({
          rounded: 'md',
          bg: 'gray.100',
          p: '2',
          textAlign: 'center',
          fontFamily: 'mono',
          fontSize: 'sm',
          wordBreak: 'break-all',
        })}
      >
        {props.secret}
      </code>
      <form
        onSubmit={(event) => {
          event.preventDefault()
          confirm.mutate({ json: { code } })
        }}
        className={css({ display: 'flex', flexDirection: 'column', gap: '3' })}
      >
        <TextField
          label="認証アプリに表示された 6 桁のコード"
          required
          inputMode="numeric"
          pattern="[0-9]{6}"
          maxLength={6}
          autoComplete="one-time-code"
          value={code}
          onChange={(event) => {
            setCode(event.target.value)
          }}
        />
        {confirm.isError && (
          <p role="alert" className={css({ fontSize: 'sm', color: 'red.600' })}>
            {status === 403 && 'コードが違います。'}
            {status === 409 && '設定の期限が切れました。もう一度始めてください。'}
            {status !== 403 &&
              status !== 409 &&
              '有効にできませんでした。コードを確認してください。'}
          </p>
        )}
        <Button type="submit" disabled={confirm.isPending}>
          有効にする
        </Button>
      </form>
      <Button variant="link" onClick={props.onClose}>
        キャンセル
      </Button>
    </Section>
  )
}
