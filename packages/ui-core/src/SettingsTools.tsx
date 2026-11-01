import { LensApiError, type LensApiClient } from '@lens/api-client'
import { Badge, Code, Table, Tabs } from '@mantine/core'
import { useState } from 'react'
import { useCapabilityCatalog } from './capability-catalog.js'
import { EmptyState, LoadingState } from './presentation.js'
import { ErrorDetail } from './RouteRunner.js'
import { SettingsWeb } from './SettingsWeb.js'

type ToolsTab = 'overview' | 'list'

/** Settings → Runtime → Capabilities → Tools. */
export function SettingsTools({ client }: { readonly client: LensApiClient }) {
  const [tab, setTab] = useState<ToolsTab>('overview')
  const query = useCapabilityCatalog(client, 'tool')
  const items = query.data?.data.items ?? []

  return (
    <div className="settings-section">
      <header className="settings-section__header">
        <div>
          <span className="settings-kicker">Capability</span>
          <h2>Tools</h2>
          <p className="settings-intro">Review the built-in tool capabilities available to Agents.</p>
        </div>
        <Badge variant="light">{items.length} tools</Badge>
      </header>
      <SettingsWeb client={client} />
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
          <article key={item.capability_id} className="settings-plugin-card settings-capability-card">
            <header>
              <div>
                <strong>{item.name}</strong>
                <Code>{item.capability_id}</Code>
              </div>
              <div className="settings-capability-card__controls">
                <Badge variant="light">tool</Badge>
              </div>
            </header>
            <p>{item.short_description}</p>
            <div className="settings-capability-card__meta">
              <span>Model surface: {item.model_surfaces.join(', ')}</span>
              <span className="settings-capability-card__mode">Load mode: {item.load_mode}</span>
            </div>
          </article>
      ))}

      {tab === 'list' && items.length > 0 && (
        <Table.ScrollContainer minWidth={760}>
          <Table highlightOnHover striped>
            <Table.Thead>
              <tr><th>ID</th><th>Version</th><th>Load mode</th><th>Model surfaces</th></tr>
            </Table.Thead>
            <Table.Tbody>
              {items.map((item) => (
                  <tr key={item.capability_id}>
                    <td><Code>{item.capability_id}</Code></td>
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
