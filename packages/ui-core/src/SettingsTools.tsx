import { LensApiError, type LensApiClient } from '@lens/api-client'
import { useState } from 'react'
import { useCapabilityCatalog } from './capability-catalog.js'
import { ErrorDetail } from './RouteRunner.js'

type ToolsTab = 'overview' | 'list'

/**
 * Tools tab (formerly "Plugins", renamed 2026-08-17 to match what it actually shows
 * — this is the safe Capability Catalog, i.e. the Agent-callable tools, not a
 * plugin management screen). Read-only view of `CAP-01`.
 *
 * Per `docs/design/webui-chat-redesign-plan.md` §2, there is no documented backend
 * Route for a global on/off toggle — only per-Agent Assignment/Load (`AG-05..08`,
 * see the Agents tab in a session for that). Both sub-tabs below are read-only
 * views of the same Catalog data, not independent data sources.
 *
 * This used to be duplicated on the "API & Tools" reference page as a second
 * "Tools" tab — removed 2026-08-17 so the same `CAP-01` data isn't shown in two
 * places; this tab is now the only place for it.
 *
 * `model_surfaces` badge added 2026-08-21: the backend Capability set grew from 8 to
 * 20 entries (real `lens-core` change, verified live), and for the first time
 * includes a `prompt_instruction`-only entry (`compact`) — a Capability the model
 * can only invoke via a slash-command mechanism, not as a directly callable Provider
 * tool. This distinction was invisible before (every prior entry was
 * `callable_schema`) but is real and worth surfacing now. This tab otherwise needed
 * no code change for the new entries — it has always rendered whatever `CAP-01`
 * returns, with no hardcoded ID list or `kind` filter.
 */
export function SettingsTools({ client }: { readonly client: LensApiClient }) {
  const [tab, setTab] = useState<ToolsTab>('overview')
  const query = useCapabilityCatalog(client)

  const items = query.data?.data.items ?? []

  return (
    <div className="settings-section">
      <p className="settings-intro">
        Read-only view of the installed Capability (tool) catalog. There is no backend Route for a
        global toggle, so nothing here is writable.
      </p>
      <div className="settings-subtabs">
        <button
          type="button"
          className={tab === 'overview' ? 'settings-subtabs__item is-active' : 'settings-subtabs__item'}
          onClick={() => setTab('overview')}
        >
          Overview
        </button>
        <button
          type="button"
          className={tab === 'list' ? 'settings-subtabs__item is-active' : 'settings-subtabs__item'}
          onClick={() => setTab('list')}
        >
          List
        </button>
      </div>

      {query.isPending && <div className="empty-state">Loading tools…</div>}
      {query.error !== null && <ErrorDetail error={normalizeError(query.error)} />}
      {!query.isPending && query.error === null && items.length === 0 && (
        <div className="empty-state">No tools are registered.</div>
      )}

      {tab === 'overview' && items.map((item) => (
        <div key={item.capability_id} className="settings-plugin-card">
          <header>
            <strong>{item.name}</strong>
            <span className="settings-plugin-card__badges">
              <span className={`status-chip status-chip--${item.load_mode === 'eager' ? 'ok' : 'info'}`}>{item.load_mode}</span>
              {!item.model_surfaces.includes('callable_schema') && (
                <span className="status-chip status-chip--warning" title="Not directly callable by the model as a Provider tool">
                  prompt-only
                </span>
              )}
            </span>
          </header>
          <p>{item.short_description}</p>
        </div>
      ))}

      {tab === 'list' && items.length > 0 && (
        <table className="settings-plugin-table">
          <thead>
            <tr><th>ID</th><th>Kind</th><th>Version</th><th>Load mode</th><th>Model surfaces</th></tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <tr key={item.capability_id}>
                <td><code>{item.capability_id}</code></td>
                <td>{item.kind}</td>
                <td>{item.definition_version}</td>
                <td>{item.load_mode}</td>
                <td>{item.model_surfaces.join(', ')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}

function normalizeError(error: unknown): LensApiError {
  if (error instanceof LensApiError) return error
  return new LensApiError({ message: error instanceof Error ? error.message : 'The operation failed.' })
}
