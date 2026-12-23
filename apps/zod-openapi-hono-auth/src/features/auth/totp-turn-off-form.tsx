import { useQueryClient } from '@tanstack/react-query'
import { DetailedError } from 'hono/client'
import { useState } from 'react'
import { css } from 'styled-system/css'

import { Button } from '@/components/button'
import { Section } from '@/components/section'
import { TextField } from '@/components/text-field'
import { getMeKey, useDeleteMeTotp } from '@/hooks'

/**
 * 2 段階認証を無効にするフォーム。
 *
 * ログインしているだけでは足りず、認証アプリのコードかリカバリーコードが要る。ログイン中の
 * 画面をほかの人に触られても、2 段階目は外せない。DELETE のリクエストには本文が無いので、
 * コードはヘッダーで送る。
 */
export function TotpTurnOffForm() {
  const queryClient = useQueryClient()
  const [code, setCode] = useState('')
  const turnOff = useDeleteMeTotp({
    mutation: { onSuccess: () => queryClient.invalidateQueries({ queryKey: getMeKey() }) },
  })
  const status: unknown =
    turnOff.error instanceof DetailedError ? turnOff.error.statusCode : undefined

  return (
    <Section title="2 段階認証">
      <p className={css({ fontSize: 'sm', color: 'gray.600' })}>
        有効です。ログインのときに認証アプリのコードを求めます。無効にするときにもコードが必要です。
      </p>
      <form
        onSubmit={(event) => {
          event.preventDefault()
          turnOff.mutate({ header: { 'Second-Factor-Code': code } })
        }}
        className={css({ display: 'flex', flexDirection: 'column', gap: '3' })}
      >
        <TextField
          label="認証アプリのコード、またはリカバリーコード"
          required
          maxLength={19}
          autoComplete="one-time-code"
          value={code}
          onChange={(event) => {
            setCode(event.target.value)
          }}
        />
        {turnOff.isError && (
          <p role="alert" className={css({ fontSize: 'sm', color: 'red.600' })}>
            {status === 403 && 'コードが違います。'}
            {status === 429 &&
              'コードの間違いが続いたため、しばらく受け付けません。時間をおいてやり直してください。'}
            {status !== 403 &&
              status !== 429 &&
              '無効にできませんでした。コードを確認してください。'}
          </p>
        )}
        <Button type="submit" variant="outline" disabled={turnOff.isPending}>
          無効にする
        </Button>
      </form>
    </Section>
  )
}
