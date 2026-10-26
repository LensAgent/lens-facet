import { LensApiError, type LensApiClient } from '@lens/api-client'
import { Badge, Code, NativeSelect, Table, Tabs, Tooltip } from '@mantine/core'
import { useState } from 'react'
import { useCapabilityCatalog } from './capability-catalog.js'
import { setPreferences, usePreferences } from './local-preferences.js'
import { EmptyState, LoadingState } from './presentation.js'
import { ErrorDetail } from './RouteRunner.js'
import { SettingsWeb } from './SettingsWeb.js'

type ToolsTab = 'overview' | 'list'

/** Settings → Runtime → Capabilities → Tools. */
export function SettingsTools({ client }: { readonly client: LensApiClient }) {
  const [tab, setTab] = useState<ToolsTab>('overview')
  const preferences = usePreferences()
  const query = useCapabilityCatalog(client, 'tool')
  const items = query.data?.data.items ?? []

  const setLoadMode = (capabilityId: string, value: 'eager' | 'deferred'): void => {
    setPreferences({
      capabilityLoadModes: {
        ...preferences.capabilityLoadModes,
        [capabilityId]: value
      }
    })
  }

  return (
    <div className="settings-section">
      <header className="settings-section__header">
        <div>
          <span className="settings-kicker">Capability</span>
          <h2>Tools</h2>
          <p className="settings-intro">Configure the built-in tool capabilities exposed to the model.</p>
        </div>
        <Badge variant="light">{items.length} tools</Badge>
      </header>
      <SettingsWeb client={client} />
      <p className="settings-note">Load mode is saved as a browser preference until the runtime configuration contract exposes a server-side override.</p>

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

      {tab === 'overview' && items.map((item) => {
        const loadMode = preferences.capabilityLoadModes[item.capability_id] ?? item.load_mode
        return (
          <article key={item.capability_id} className="settings-plugin-card settings-capability-card">
            <header>
              <div>
                <strong>{item.name}</strong>
                <Code>{item.capability_id}</Code>
              </div>
              <div className="settings-capability-card__controls">
                <Badge variant="light">tool</Badge>
                <NativeSelect
                  aria-label={`Load mode for ${item.capability_id}`}
                  data={[{ value: 'eager', label: 'Eager' }, { value: 'deferred', label: 'Deferred' }]}
                  value={loadMode}
                  onChange={(event) => setLoadMode(item.capability_id, event.target.value as 'eager' | 'deferred')}
                />
              </div>
            </header>
            <p>{item.short_description}</p>
            <div className="settings-capability-card__meta">
              <span>Model surface: {item.model_surfaces.join(', ')}</span>
              <Tooltip label="The selected load mode only changes this browser's Settings preference for now.">
                <span className="settings-capability-card__mode">{loadMode}</span>
              </Tooltip>
            </div>
          </article>
        )
      })}

      {tab === 'list' && items.length > 0 && (
        <Table.ScrollContainer minWidth={760}>
          <Table highlightOnHover striped>
            <Table.Thead>
              <tr><th>ID</th><th>Version</th><th>Load mode</th><th>Model surfaces</th></tr>
            </Table.Thead>
            <Table.Tbody>
              {items.map((item) => {
                const loadMode = preferences.capabilityLoadModes[item.capability_id] ?? item.load_mode
                return (
                  <tr key={item.capability_id}>
                    <td><Code>{item.capability_id}</Code></td>
                    <td>{item.definition_version}</td>
                    <td>
                      <NativeSelect
                        aria-label={`Load mode for ${item.capability_id}`}
                        data={[{ value: 'eager', label: 'Eager' }, { value: 'deferred', label: 'Deferred' }]}
                        value={loadMode}
                        onChange={(event) => setLoadMode(item.capability_id, event.target.value as 'eager' | 'deferred')}
                      />
                    </td>
                    <td>{item.model_surfaces.join(', ')}</td>
                  </tr>
                )
              })}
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
