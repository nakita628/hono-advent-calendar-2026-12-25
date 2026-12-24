import { useQueryClient } from '@tanstack/react-query'
import { css } from 'styled-system/css'

import { Button } from '@/components/button'
import { Section } from '@/components/section'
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
      onSuccess: () => queryClient.invalidateQueries({ queryKey: getMeDevicesQueryKey() }),
    },
  })
  const logoutOthers = useDeleteMeDevices({
    mutation: {
      onSuccess: () => queryClient.invalidateQueries({ queryKey: getMeDevicesQueryKey() }),
    },
  })
  const isPending = logout.isPending || logoutOthers.isPending

  return (
    <Section title="ログイン中の端末">
      {devices.isPending && (
        <p className={css({ fontSize: 'sm', color: 'gray.600' })}>読み込み中…</p>
      )}
      {devices.isError && (
        <p role="alert" className={css({ fontSize: 'sm', color: 'red.600' })}>
          端末の一覧を読み込めませんでした。しばらくしてから再読み込みしてください。
        </p>
      )}
      {devices.data !== undefined && (
        <ul
          aria-label="ログイン中の端末"
          className={css({ display: 'flex', flexDirection: 'column', gap: '3' })}
        >
          {devices.data.map((device) => (
            <li
              key={device.id}
              className={css({
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '3',
              })}
            >
              <div className={css({ minW: '0', overflowWrap: 'anywhere' })}>
                <p>{device.name}</p>
                <p className={css({ fontSize: 'sm', color: 'gray.600' })}>
                  最後に使った日時:{' '}
                  <time dateTime={device.lastUsedAt} className={css({ whiteSpace: 'nowrap' })}>
                    {new Date(device.lastUsedAt).toLocaleString('ja-JP', {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                    })}
                  </time>
                </p>
              </div>
              {device.current ? (
                <span className={css({ flexShrink: '0', fontSize: 'sm', fontWeight: 'bold' })}>
                  この端末
                </span>
              ) : (
                <div className={css({ flexShrink: '0' })}>
                  <Button
                    variant="outline"
                    aria-label={`${device.name} をログアウト`}
                    disabled={isPending}
                    onClick={() => {
                      logout.mutate({ param: { id: device.id } })
                    }}
                  >
                    ログアウト
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {devices.data?.some((device) => !device.current) === true && (
        <>
          <p className={css({ fontSize: 'sm', color: 'gray.600' })}>
            ログアウトさせた端末は、最長 5 分で使えなくなります。
          </p>
          <Button
            variant="outline"
            disabled={isPending}
            onClick={() => {
              logoutOthers.mutate()
            }}
          >
            ほかの端末をすべてログアウト
          </Button>
        </>
      )}
      {(logout.isError || logoutOthers.isError) && (
        <p role="alert" className={css({ fontSize: 'sm', color: 'red.600' })}>
          端末をログアウトできませんでした。もう一度お試しください。
        </p>
      )}
    </Section>
  )
}
