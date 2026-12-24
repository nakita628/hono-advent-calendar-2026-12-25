import type { QueryClient } from '@tanstack/react-query'
import { createRootRouteWithContext, Outlet } from '@tanstack/react-router'
import { TanStackRouterDevtools } from '@tanstack/react-router-devtools'
import { css } from 'styled-system/css'

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  component: () => (
    <>
      <div
        className={css({
          display: 'flex',
          minH: '100dvh',
          flexDirection: 'column',
          alignItems: 'center',
          bg: 'background',
          px: 'lg',
          pt: 'clamp(32px, 12vh, 120px)',
          pb: 'xxl',
          fontFamily: 'sans',
          fontSize: 'md',
          color: 'text',
        })}
      >
        <Outlet />
      </div>
      <TanStackRouterDevtools />
    </>
  ),
})
