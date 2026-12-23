import * as stylex from '@stylexjs/stylex'
import { useQueryClient } from '@tanstack/react-query'
import { DetailedError } from 'hono/client'
import { useForm } from 'react-hook-form'
import toast from 'react-hot-toast'

import { Alert } from '@/components/alert'
import { Button } from '@/components/button'
import { Section } from '@/components/section'
import { TextField } from '@/components/text-field'
import { getMeKey, useDeleteMeTotp } from '@/hooks'
import { colors, font, space } from '@/styles/tokens.stylex'

const styles = stylex.create({
  text: {
    color: colors.textMuted,
    fontSize: font.sm,
  },
  form: {
    gap: space.md,
    display: 'flex',
    flexDirection: 'column',
  },
})

/**
 * 2 段階認証を無効にするフォーム。
 *
 * ログインしているだけでは足りず、認証アプリのコードかリカバリーコードが要る。ほかの人の手に渡った
 * ログインでは、2 段階目を外せない。DELETE のリクエストには本文が無いので、コードはヘッダーで送る。
 */
export function TotpTurnOffForm() {
  const queryClient = useQueryClient()
  const { register, handleSubmit } = useForm({ defaultValues: { code: '' } })
  const turnOff = useDeleteMeTotp({
    mutation: {
      onSuccess: () => {
        toast.success('2 段階認証を無効にしました。')
        return queryClient.invalidateQueries({ queryKey: getMeKey() })
      },
    },
  })
  const status: unknown =
    turnOff.error instanceof DetailedError ? turnOff.error.statusCode : undefined

  return (
    <Section title="2 段階認証">
      <p {...stylex.props(styles.text)}>
        有効です。ログインのときに認証アプリのコードを求めます。無効にするときにもコードが必要です。
      </p>
      <form
        onSubmit={(event) => {
          void handleSubmit((fields) => {
            turnOff.mutate({ header: { 'Second-Factor-Code': fields.code } })
          })(event)
        }}
        {...stylex.props(styles.form)}
      >
        <TextField
          {...register('code')}
          label="認証アプリのコード、またはリカバリーコード"
          required
          maxLength={19}
          autoComplete="one-time-code"
        />
        {turnOff.isError && (
          <Alert>
            {status === 403 && 'コードが違います。'}
            {status === 429 &&
              'コードの間違いが続いたため、しばらく受け付けません。時間をおいてやり直してください。'}
            {status !== 403 &&
              status !== 429 &&
              '無効にできませんでした。コードを確認してください。'}
          </Alert>
        )}
        <Button type="submit" variant="secondary" size="small" disabled={turnOff.isPending}>
          無効にする
        </Button>
      </form>
    </Section>
  )
}
