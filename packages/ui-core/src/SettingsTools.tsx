import { LensApiError, type LensApiClient } from '@lens/api-client'
import { Badge, Code, Table, Tabs, Tooltip } from '@mantine/core'
import { useState } from 'react'
import { useCapabilityCatalog } from './capability-catalog.js'
import { EmptyState, LoadingState } from './presentation.js'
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
      <Tabs value={tab} onChange={(value) => value !== null && setTab(value as ToolsTab)}>
        <Tabs.List>
          <Tabs.Tab value="overview">Overview</Tabs.Tab>
          <Tabs.Tab value="list">List</Tabs.Tab>
        </Tabs.List>
      </Tabs>

      {query.isPending && <LoadingState>Loading tools…</LoadingState>}
      {query.error !== null && <ErrorDetail error={normalizeError(query.error)} />}
      {!query.isPending && query.error === null && items.length === 0 && (
        <EmptyState>No tools are registered.</EmptyState>
      )}

      {tab === 'overview' && items.map((item) => (
        <div key={item.capability_id} className="settings-plugin-card">
          <header>
            <strong>{item.name}</strong>
            <span className="settings-plugin-card__badges">
              <Badge color={item.load_mode === 'eager' ? 'green' : 'gray'} variant="light">{item.load_mode}</Badge>
              {!item.model_surfaces.includes('callable_schema') && (
                <Tooltip label="Available through prompt instructions only">
                  <Badge color="yellow" variant="light">prompt-only</Badge>
                </Tooltip>
              )}
            </span>
          </header>
          <p>{item.short_description}</p>
        </div>
      ))}

      {tab === 'list' && items.length > 0 && (
        <Table.ScrollContainer minWidth={720}>
          <Table highlightOnHover striped>
          <Table.Thead>
            <tr><th>ID</th><th>Kind</th><th>Version</th><th>Load mode</th><th>Model surfaces</th></tr>
          </Table.Thead>
          <Table.Tbody>
            {items.map((item) => (
              <tr key={item.capability_id}>
                <td><Code>{item.capability_id}</Code></td>
                <td>{item.kind}</td>
                <td>{item.definition_version}</td>
                <td>{item.load_mode}</td>
                <td>{item.model_surfaces.join(', ')}</td>
              </tr>
            ))}
          </Table.Tbody>
          </Table>
        </Table.ScrollContainer>
      )}
    </div>
  )
}

function normalizeError(error: unknown): LensApiError {
  if (error instanceof LensApiError) return error
  return new LensApiError({ message: error instanceof Error ? error.message : 'The operation failed.' })
}
