import { LensApiError, ROUTE_BY_ID, type LensApiClient } from '@lens/api-client'
import type { ConfigDocument, ConfigOptions, WebSearchOptions } from '@lens/contracts-types'
import { Button, Checkbox, NativeSelect } from '@mantine/core'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { applyEdits, modify, parse } from 'jsonc-parser'
import { useEffect, useState } from 'react'
import { ErrorDetail } from './RouteRunner.js'
import { LoadingState } from './presentation.js'

const configKey = ['lens-settings', 'config']
const optionsKey = ['lens-settings', 'config-options']

export function WebSearchFacts({ value }: { readonly value: WebSearchOptions | undefined }) {
  if (value === undefined) return <p>Web capability information has not been provided by Core.</p>
  const effective = [value.native_enabled ? 'native' : '', value.standalone_enabled ? 'standalone' : ''].filter(Boolean).join(' + ') || 'none'
  return <div className="settings-note">
    <p>Configured search: <strong>{value.mode}</strong> · Available paths: <strong>{effective}</strong></p>
    {value.unavailable_reason !== null && <p role="status">Configuration is not fully satisfied: this model has no declared native search support.</p>}
  </div>
}

export function SettingsWeb({ client }: { readonly client: LensApiClient }) {
  const queries = useQueryClient()
  const config = useQuery({ queryKey: configKey, queryFn: async ({ signal }) => client.request<ConfigDocument>({ route: route('CFG-01'), signal }) })
  const options = useQuery({ queryKey: optionsKey, queryFn: async ({ signal }) => client.request<ConfigOptions>({ route: route('CORE-15'), signal }) })
  const document = config.data?.data
  const [mode, setMode] = useState<WebSearchOptions['mode']>('standalone')
  const [fetchEnabled, setFetchEnabled] = useState(true)
  useEffect(() => {
    if (document?.content == null) return
    const value = parse(document.content) as { web?: { search?: { mode?: WebSearchOptions['mode'] }; fetch?: { enabled?: boolean } } }
    setMode(value.web?.search?.mode ?? 'standalone')
    setFetchEnabled(value.web?.fetch?.enabled ?? true)
  }, [document?.content])
  const save = useMutation({
    mutationFn: async () => {
      if (document?.content == null) throw new Error('Configuration is unavailable.')
      let content = document.content
      const formattingOptions = { insertSpaces: true, tabSize: 2, eol: '\n' }
      content = applyEdits(content, modify(content, ['web', 'search', 'mode'], mode, { formattingOptions }))
      content = applyEdits(content, modify(content, ['web', 'fetch', 'enabled'], fetchEnabled, { formattingOptions }))
      return client.request<ConfigDocument>({ route: route('CFG-03'), body: { content, expected_file_digest: document.file_digest } })
    },
    onSuccess: async () => {
      await queries.invalidateQueries({ queryKey: configKey })
      await queries.invalidateQueries({ queryKey: optionsKey })
      await queries.invalidateQueries({ predicate: query => query.meta?.readRoute === '/api/v1/capabilities' })
    }
  })
  if (config.isPending) return <LoadingState>Loading web settings…</LoadingState>
  if (config.error) return <ErrorDetail error={error(config.error)} />
  return <section className="settings-provider" aria-label="Web search and fetch">
    <header><strong>Web search and fetch</strong></header>
    <div className="settings-form-grid">
      <label><span>Search mode</span><NativeSelect aria-label="Search mode" value={mode} onChange={event => setMode(event.target.value as WebSearchOptions['mode'])} data={['none', 'native', 'standalone', 'both']} /></label>
      <label><span>Independent search service</span><NativeSelect aria-label="Independent search service" value="exa" data={[{ value: 'exa', label: 'Exa' }]} disabled /></label>
      <Checkbox label="Enable independent page fetch" checked={fetchEnabled} onChange={event => setFetchEnabled(event.currentTarget.checked)} />
    </div>
    <p className="settings-note">Native search runs in the current model request. Standalone search calls an independent service. Both makes both paths available without automatically running either twice. Fetch controls the separate page-fetch tool; native search may include page reading.</p>
    <p className="settings-note">Native search also requires this Agent’s web_search policy to allow external access before a model request. Per-call approval cannot pause provider-side searches.</p>
    <Button disabled={document?.content == null || save.isPending} loading={save.isPending} onClick={() => save.mutate()}>Save web settings</Button>
    {save.error && <ErrorDetail error={error(save.error)} />}
    {save.isSuccess && <p role="status">Web settings saved. New requests use the active configuration.</p>}
    {options.error && <ErrorDetail error={error(options.error)} />}
    {options.data?.data.models.map(model => <div key={model.model_reference}><strong>{model.model_reference}</strong><WebSearchFacts value={model.web_search} /></div>)}
  </section>
}

function route(id: string) {
  const value = ROUTE_BY_ID.get(id)
  if (value === undefined) throw new Error(`Missing route ${id}`)
  return value
}
function error(value: unknown): LensApiError {
  return value instanceof LensApiError ? value : new LensApiError({ message: value instanceof Error ? value.message : String(value) })
}
