import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { ReactQueryDevtools } from '@tanstack/react-query-devtools'
import { createRouter, RouterProvider } from '@tanstack/react-router'
import { DetailedError } from 'hono/client'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

import { Toaster } from '@/components/toaster'
import { routeTree } from '@/routeTree.gen'

// グローバルなリセット CSS。ビルドでは StyleX が、すべての `stylex.create()` の CSS をこの
// ファイルに足す。
import './style.css'

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // 4xx は再試行しても変わらない（未ログインの間は 401 が普通の応答）。再試行するのはサーバーか
      // ネットワークの失敗だけ。
      retry: (failureCount, error) =>
        failureCount < 3 && !(error instanceof DetailedError && error.statusCode < 500),
    },
  },
})

const router = createRouter({ routeTree, context: { queryClient } })

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router
  }
}

const rootElement = document.getElementById('root')
if (rootElement === null) {
  throw new Error('ルート要素が見つかりません')
}

createRoot(rootElement).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
      <Toaster />
      <ReactQueryDevtools initialIsOpen={false} />
    </QueryClientProvider>
  </StrictMode>,
)
