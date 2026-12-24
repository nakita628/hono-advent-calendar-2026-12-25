import * as stylex from '@stylexjs/stylex'
import { useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'

import { Alert } from '@/components/alert'
import { Button } from '@/components/button'
import { Section } from '@/components/section'
import {
  getMeDevicesQueryKey,
  useDeleteMeDevices,
  useDeleteMeDevicesId,
  useMeDevices,
} from '@/hooks'
import { colors, font, space } from '@/styles/tokens.stylex'

const styles = stylex.create({
  text: {
    color: colors.textMuted,
    fontSize: font.sm,
  },
  list: {
    gap: space.md,
    display: 'flex',
    flexDirection: 'column',
  },
  device: {
    gap: space.md,
    alignItems: 'center',
    display: 'flex',
    justifyContent: 'space-between',
  },
  name: {
    overflowWrap: 'anywhere',
    minWidth: 0,
  },
  time: {
    whiteSpace: 'nowrap',
  },
  current: {
    flexShrink: 0,
    fontSize: font.sm,
    fontWeight: 700,
  },
  action: {
    flexShrink: 0,
  },
})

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
    <Section title="ログイン中の端末">
      {devices.isPending && <p {...stylex.props(styles.text)}>読み込み中…</p>}
      {devices.isError && (
        <Alert>端末の一覧を読み込めませんでした。しばらくしてから再読み込みしてください。</Alert>
      )}
      {devices.data !== undefined && (
        <ul aria-label="ログイン中の端末" {...stylex.props(styles.list)}>
          {devices.data.map((device) => (
            <li key={device.id} {...stylex.props(styles.device)}>
              <div {...stylex.props(styles.name)}>
                <p>{device.name}</p>
                <p {...stylex.props(styles.text)}>
                  最後に使った日時:{' '}
                  <time dateTime={device.lastUsedAt} {...stylex.props(styles.time)}>
                    {new Date(device.lastUsedAt).toLocaleString('ja-JP', {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                    })}
                  </time>
                </p>
              </div>
              {device.current ? (
                <span {...stylex.props(styles.current)}>この端末</span>
              ) : (
                <div {...stylex.props(styles.action)}>
                  <Button
                    variant="secondary"
                    size="small"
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
          <p {...stylex.props(styles.text)}>
            ログアウトさせた端末は、最長 5 分で使えなくなります。
          </p>
          <Button
            variant="secondary"
            size="small"
            disabled={isPending}
            onClick={() => {
              logoutOthers.mutate()
            }}
          >
            ほかの端末をすべてログアウト
          </Button>
        </>
      )}
    </Section>
  )
}
