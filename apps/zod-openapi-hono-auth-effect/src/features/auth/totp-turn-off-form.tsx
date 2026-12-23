import { useQueryClient } from '@tanstack/react-query'
import { DetailedError } from 'hono/client'
import { useForm } from 'react-hook-form'
import toast from 'react-hot-toast'

import { TextField } from '@/components/text-field'
import { getMeKey, useDeleteMeTotp } from '@/hooks'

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
    <section className="flex flex-col gap-3 rounded border border-gray-300 p-4">
      <h2 className="font-bold">2 段階認証</h2>
      <p className="text-sm text-gray-600">
        有効です。ログインのときに認証アプリのコードを求めます。無効にするときにもコードが必要です。
      </p>
      <form
        onSubmit={(event) => {
          void handleSubmit((fields) => {
            turnOff.mutate({ header: { 'Second-Factor-Code': fields.code } })
          })(event)
        }}
        className="flex flex-col gap-3"
      >
        <TextField
          {...register('code')}
          label="認証アプリのコード、またはリカバリーコード"
          required
          maxLength={19}
          autoComplete="one-time-code"
        />
        {turnOff.isError && (
          <p role="alert" className="text-sm text-red-600">
            {status === 403 && 'コードが違います。'}
            {status === 429 &&
              'コードの間違いが続いたため、しばらく受け付けません。時間をおいてやり直してください。'}
            {status !== 403 &&
              status !== 429 &&
              '無効にできませんでした。コードを確認してください。'}
          </p>
        )}
        <button
          type="submit"
          disabled={turnOff.isPending}
          className="rounded border border-gray-300 px-4 py-2 text-sm disabled:opacity-50"
        >
          無効にする
        </button>
      </form>
    </section>
  )
}
