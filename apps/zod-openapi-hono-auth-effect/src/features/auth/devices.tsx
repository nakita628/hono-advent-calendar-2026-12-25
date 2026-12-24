import { useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'

import {
  getMeDevicesQueryKey,
  useDeleteMeDevices,
  useDeleteMeDevicesId,
  useMeDevices,
} from '@/hooks'

/**
 * ログイン中の端末の一覧。ほかの端末を、1 台ずつ、またはまとめてログアウトさせる。
 *
 * この端末のログアウトは、アカウントの「ログアウト」ボタンが行う。ほかの端末はもう一度ログインすれば
 * 元に戻るので、確認はしない。
 */
export function Devices() {
  const queryClient = useQueryClient()
  const devices = useMeDevices()
  const logout = useDeleteMeDevicesId({
    mutation: {
      onSuccess: () => {
        toast.success('端末をログアウトしました。')
        return queryClient.invalidateQueries({ queryKey: getMeDevicesQueryKey() })
      },
      onError: () => {
        toast.error('端末をログアウトできませんでした。もう一度お試しください。')
      },
    },
  })
  const logoutOthers = useDeleteMeDevices({
    mutation: {
      onSuccess: () => {
        toast.success('ほかの端末をすべてログアウトしました。')
        return queryClient.invalidateQueries({ queryKey: getMeDevicesQueryKey() })
      },
      onError: () => {
        toast.error('端末をログアウトできませんでした。もう一度お試しください。')
      },
    },
  })
  const isPending = logout.isPending || logoutOthers.isPending

  return (
    <section className="flex flex-col gap-3 rounded border border-gray-300 p-4">
      <h2 className="font-bold">ログイン中の端末</h2>
      {devices.isPending && <p className="text-sm text-gray-600">読み込み中…</p>}
      {devices.isError && (
        <p role="alert" className="text-sm text-red-600">
          端末の一覧を読み込めませんでした。しばらくしてから再読み込みしてください。
        </p>
      )}
      {devices.data !== undefined && (
        <ul aria-label="ログイン中の端末" className="flex flex-col gap-3">
          {devices.data.map((device) => (
            <li key={device.id} className="flex items-center justify-between gap-3">
              <div className="min-w-0 wrap-anywhere">
                <p>{device.name}</p>
                <p className="text-sm text-gray-600">
                  最後に使った日時:{' '}
                  <time dateTime={device.lastUsedAt} className="whitespace-nowrap">
                    {new Date(device.lastUsedAt).toLocaleString('ja-JP', {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                    })}
                  </time>
                </p>
              </div>
              {device.current ? (
                <span className="shrink-0 text-sm font-bold">この端末</span>
              ) : (
                <button
                  type="button"
                  aria-label={`${device.name} をログアウト`}
                  disabled={isPending}
                  onClick={() => {
                    logout.mutate({ param: { id: device.id } })
                  }}
                  className="shrink-0 rounded border border-gray-300 px-3 py-1 text-sm disabled:opacity-50"
                >
                  ログアウト
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {devices.data?.some((device) => !device.current) === true && (
        <>
          <p className="text-sm text-gray-600">
            ログアウトさせた端末は、最長 5 分で使えなくなります。
          </p>
          <button
            type="button"
            disabled={isPending}
            onClick={() => {
              logoutOthers.mutate()
            }}
            className="rounded border border-gray-300 px-4 py-2 text-sm disabled:opacity-50"
          >
            ほかの端末をすべてログアウト
          </button>
        </>
      )}
    </section>
  )
}
