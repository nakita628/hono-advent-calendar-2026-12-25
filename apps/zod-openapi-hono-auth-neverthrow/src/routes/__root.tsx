import * as stylex from '@stylexjs/stylex'
import type { QueryClient } from '@tanstack/react-query'
import { createRootRouteWithContext, Outlet } from '@tanstack/react-router'
import { TanStackRouterDevtools } from '@tanstack/react-router-devtools'

import { colors, font, space } from '@/styles/tokens.stylex'

// StyleX がスタイルを付けるのは要素で、`body` ではない。ページの背景はこの要素で、高さは画面以上
// ある。中身は自分の高さに関わらず同じ位置から始まるので、2 つのフォームを切り替えてもタイトルは
// 動かない。
const styles = stylex.create({
  page: {
    paddingInline: space.lg,
    alignItems: 'center',
    backgroundColor: colors.background,
    color: colors.text,
    display: 'flex',
    flexDirection: 'column',
    fontFamily: font.sans,
    fontSize: font.md,
    paddingBlockEnd: space.xxl,
    paddingBlockStart: 'clamp(32px, 12vh, 120px)',
    minHeight: '100dvh',
  },
})

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  component: () => (
    <>
      <div {...stylex.props(styles.page)}>
        <Outlet />
      </div>
      <TanStackRouterDevtools />
    </>
  ),
})
