import { LensApiClient, createBrowserFingerprint, createBrowserIdentity } from '@lens/api-client'
import { connectionStore, SyncController } from '@lens/domain'
import { App, mountWorkspace, WorkspaceHost } from '@lens/ui-core'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { startLocationSync } from './location.js'
import './styles.css'
import './workspace.scss'

// Bumped by hand when a change needs to be confirmed as loaded in a browser.
const BUILD_MARKER = 'teal-ink-workspace'

async function main(): Promise<void> {
  const identityStorage = 'lens-facet.browser-fingerprint'
  const fingerprint = window.localStorage.getItem(identityStorage) ?? await createBrowserFingerprint()
  const identity = await createBrowserIdentity(fingerprint)
  window.localStorage.setItem(identityStorage, fingerprint)
  const client = new LensApiClient({ identity, credentialStorage: window.localStorage })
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
  // URL mirroring starts before the first render so a deep link is already applied.
  startLocationSync()
  // Stamp the loaded build where it is readable without devtools. A browser tab holding an
  // older module graph keeps talking to the Server indefinitely and is otherwise
  // indistinguishable from a current one, which makes "am I looking at stale code?"
  // unanswerable. No HTTP: api-client owns network access (webui-implementation.md).
  document.documentElement.dataset.facetBuild = BUILD_MARKER
  document.title = 'Lens Facet'
  const root = document.getElementById('root')
  if (root === null) throw new Error('Missing #root element.')
  const unmount = mountWorkspace(root, host => {
    const panels = createRoot(host.content)
    panels.render(
      <StrictMode>
        <WorkspaceHost.Provider value={host}>
          <QueryClientProvider client={queryClient}><App client={client} sync={sync} /></QueryClientProvider>
        </WorkspaceHost.Provider>
      </StrictMode>
    )
    return () => panels.unmount()
  })
  import.meta.hot?.dispose(unmount)
}

function sameReadRoute(changed: string, cached: string): boolean {
  const left = changed.split('?')[0]
  const right = cached.split('?')[0]
  if (left === right) return true
  return left !== undefined && right !== undefined && (left.startsWith(`${right}/`) || right.startsWith(`${left}/`))
}

void main()
