import { LensApiError, ROUTE_BY_ID, type LensApiClient, type RouteDefinition } from '@lens/api-client'
import type { CapabilityCatalogEntry, Page } from '@lens/contracts-types'
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { ErrorDetail } from './RouteRunner.js'

type PluginTab = 'configuration' | 'list'

/**
 * Plugins tab (Phase 4). Read-only view of the safe Capability Catalog (`CAP-01`).
 * Per `docs/design/webui-chat-redesign-plan.md` §2, there is no documented backend
 * Route for a global plugin on/off toggle — only per-Agent Assignment/Load
 * (`AG-05..08`), which is a different, not-yet-implemented concern — so both
 * sub-tabs below are read-only views of the same Catalog data, not independent
 * "configuration" and "list" data sources.
 */
export function SettingsPlugins({ client }: { readonly client: LensApiClient }) {
  const [tab, setTab] = useState<PluginTab>('configuration')
  const query = useQuery({
    queryKey: ['lens-settings', 'capabilities'],
    queryFn: async ({ signal }) => client.request<Page<CapabilityCatalogEntry>>({
      route: requireRoute('CAP-01'),
      query: { limit: 100 },
      signal
    }),
    meta: { readRoute: '/api/v1/capabilities' }
  })

  const items = query.data?.data.items ?? []

  return (
    <div className="settings-section">
      <p className="settings-intro">
        Read-only view of the installed Capability catalog. There is no backend Route for a
        global plugin toggle, so nothing here is writable.
      </p>
      <div className="settings-subtabs">
        <button
          type="button"
          className={tab === 'configuration' ? 'settings-subtabs__item is-active' : 'settings-subtabs__item'}
          onClick={() => setTab('configuration')}
        >
          Plugin configuration
        </button>
        <button
          type="button"
          className={tab === 'list' ? 'settings-subtabs__item is-active' : 'settings-subtabs__item'}
          onClick={() => setTab('list')}
        >
          Plugin list
        </button>
      </div>

      {query.isPending && <div className="empty-state">Loading capabilities…</div>}
      {query.error !== null && <ErrorDetail error={normalizeError(query.error)} />}
      {!query.isPending && query.error === null && items.length === 0 && (
        <div className="empty-state">No capabilities are registered.</div>
      )}

      {tab === 'configuration' && items.map((item) => (
        <div key={item.capability_id} className="settings-plugin-card">
          <header>
            <strong>{item.name}</strong>
            <span className={`status-chip status-chip--${item.load_mode === 'eager' ? 'ok' : 'info'}`}>{item.load_mode}</span>
          </header>
          <p>{item.short_description}</p>
        </div>
      ))}

      {tab === 'list' && items.length > 0 && (
        <table className="settings-plugin-table">
          <thead>
            <tr><th>ID</th><th>Kind</th><th>Version</th><th>Load mode</th></tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <tr key={item.capability_id}>
                <td><code>{item.capability_id}</code></td>
                <td>{item.kind}</td>
                <td>{item.definition_version}</td>
                <td>{item.load_mode}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}

function requireRoute(id: string): RouteDefinition {
  const route = ROUTE_BY_ID.get(id)
  if (route === undefined) throw new Error(`Missing ${id} Route Catalog entry.`)
  return route
}

function normalizeError(error: unknown): LensApiError {
  if (error instanceof LensApiError) return error
  return new LensApiError({ message: error instanceof Error ? error.message : 'The operation failed.' })
}
