import * as stylex from '@stylexjs/stylex'
import toast from 'react-hot-toast'

import { Button } from '@/components/button'
import { Section } from '@/components/section'
import { TotpSetup } from '@/features/auth/totp-setup'
import { TotpTurnOffForm } from '@/features/auth/totp-turn-off-form'
import { usePostMeTotp } from '@/hooks'
import { colors, font } from '@/styles/tokens.stylex'

const styles = stylex.create({
  text: {
    color: colors.textMuted,
    fontSize: font.sm,
  },
})

/**
 * ログイン中のユーザーの 2 段階認証。認証アプリで有効にし、無効にもできる。
 *
 * 有効にするのはここから始まる。サーバーが秘密を発行し、設定を閉じるまで `TotpSetup` を表示する。
 * 設定を確かめて有効になった後も表示し続ける。リカバリーコードを見せるのがそこだから。ページは何も
 * 保存しない。秘密は mutation の状態にだけあり、設定を閉じると消える。
 */
export function TwoStepVerification(props: { readonly totpEnabled: boolean }) {
  const setup = usePostMeTotp({
    mutation: {
      onError: () => {
        toast.error('設定を始められませんでした。もう一度お試しください。')
      },
    },
  })

  if (setup.data !== undefined) {
    return (
      <TotpSetup
        secret={setup.data.secret}
        uri={setup.data.uri}
        onClose={() => {
          setup.reset()
        }}
      />
    )
  }

  if (props.totpEnabled) {
    return <TotpTurnOffForm />
  }

  return (
    <Section title="2 段階認証">
      <p {...stylex.props(styles.text)}>
        無効です。有効にすると、ログインのときに認証アプリのコードも求めます。
      </p>
      <Button
        variant="secondary"
        size="small"
        disabled={setup.isPending}
        onClick={() => {
          setup.mutate()
        }}
      >
        設定する
      </Button>
    </Section>
  )
}
