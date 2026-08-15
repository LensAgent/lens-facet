import { LensApiClient, createBrowserFingerprint, createBrowserIdentity } from '@lens/api-client'
import { connectionStore, SyncController } from '@lens/domain'
import { App } from '@lens/ui-core'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './styles.css'

const FINGERPRINT_KEY = 'lens-facet.browser-fingerprint.v1'

async function main(): Promise<void> {
  const stored = localStorage.getItem(FINGERPRINT_KEY)
  const fingerprint = stored ?? createBrowserFingerprint()
  if (stored === null) localStorage.setItem(FINGERPRINT_KEY, fingerprint)
  const identity = await createBrowserIdentity(fingerprint)
  const client = new LensApiClient({ identity })
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false, refetchOnWindowFocus: false, staleTime: 2_000 },
      mutations: { retry: false }
    }
  })
  client.subscribeLogs((entry) => connectionStore.getState().recordRequest(entry))
  const sync = new SyncController(client, {
    invalidate: (readRoutes) => {
      void queryClient.invalidateQueries({
        predicate: (query) => {
          const readRoute = query.meta?.readRoute
          return typeof readRoute === 'string' && readRoutes.some((route) => sameReadRoute(route, readRoute))
        }
      })
    }
  })
  const root = document.getElementById('root')
  if (root === null) throw new Error('Missing #root element.')
  createRoot(root).render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <App
          client={client}
          sync={sync}
          resetIdentity={() => {
            localStorage.removeItem(FINGERPRINT_KEY)
            location.reload()
          }}
        />
      </QueryClientProvider>
    </StrictMode>
  )
}

function sameReadRoute(changed: string, cached: string): boolean {
  const left = changed.split('?')[0]
  const right = cached.split('?')[0]
  if (left === right) return true
  return left !== undefined && right !== undefined && (left.startsWith(`${right}/`) || right.startsWith(`${left}/`))
}

void main()
