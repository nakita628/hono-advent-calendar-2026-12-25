import type { QueryClient } from '@tanstack/react-query'
import { createRootRouteWithContext, Outlet } from '@tanstack/react-router'
import { TanStackRouterDevtools } from '@tanstack/react-router-devtools'

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  component: () => (
    <>
      <div className="flex min-h-dvh flex-col items-center bg-background px-4 pt-[clamp(32px,12vh,120px)] pb-8 font-sans text-md text-text">
        <Outlet />
      </div>
      <TanStackRouterDevtools />
    </>
  ),
})
