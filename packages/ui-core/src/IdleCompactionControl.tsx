import { LensApiError, ROUTE_BY_ID, type LensApiClient } from '@lens/api-client'
import type { ConfigOptions, IdleCompactionStatus } from '@lens/contracts-types'
import { connectionStore, queryKeys } from '@lens/domain'
import { Switch } from '@mantine/core'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useStore } from 'zustand'
import { ErrorDetail } from './RouteRunner.js'

export function IdleCompactionControl({ client, agentId }: { readonly client: LensApiClient; readonly agentId: string }) {
  const phase = useStore(connectionStore, state => state.phase)
  const queryClient = useQueryClient()
  const options = useQuery({
    queryKey: queryKeys.route(client.scopeKey, 'CORE-15', {}, {}),
    queryFn: async ({ signal }) => client.request<ConfigOptions>({ route: route('CORE-15'), signal }),
    enabled: phase === 'synced'
  })
  const supported = options.data?.data.idle_compaction_supported === true
  const key = queryKeys.route(client.scopeKey, 'CTX-15', { agent_id: agentId }, {})
  const status = useQuery({
    queryKey: key,
    queryFn: async ({ signal }) => parseStatus((await client.request<unknown>({ route: route('CTX-15'), path: { agent_id: agentId }, signal })).data, agentId),
    enabled: supported && phase === 'synced',
    refetchInterval: 15_000
  })
  const update = useMutation({
    mutationFn: async (enabled: boolean) => {
      if (status.data === undefined) throw new Error('Idle Compaction status is unavailable.')
      return parseStatus((await client.request<unknown>({ route: route('CTX-16'), path: { agent_id: agentId },
        body: { enabled, expected_revision: status.data.revision } })).data, agentId)
    },
    onSuccess: value => queryClient.setQueryData(key, value),
    onError: () => { void queryClient.invalidateQueries({ queryKey: key }) }
  })
  if (!supported) return null
  const current = status.data
  const usage = current?.last_attempt_usage
  const input = typeof usage?.input_tokens === 'number' ? usage.input_tokens.toLocaleString() : null
  const output = typeof usage?.output_tokens === 'number' ? usage.output_tokens.toLocaleString() : null
  return <section className="session-agent-create">
    <header><strong>Idle compaction</strong></header>
    <Switch label="Allow idle compaction for this Agent" checked={current?.enabled === true}
      disabled={current === undefined || update.isPending || phase !== 'synced'} onChange={event => update.mutate(event.currentTarget.checked)} />
    <p className="settings-note">Uses the current client's authorization. Model requests may incur costs.</p>
    {current !== undefined && <>
      <p>{current.global_enabled ? `Status: ${current.state}` : `Paused in global settings · Last status: ${current.state}`}</p>
      {current.last_context_revision !== null && <p>Last attempted Context revision: {current.last_context_revision}</p>}
      {current.last_error_code !== null && <p role="status">{current.last_error_code}</p>}
      {(input !== null || output !== null) && <p>Last attempt usage: {input ?? 'unknown'} input / {output ?? 'unknown'} output tokens</p>}
    </>}
    {status.error !== null && <ErrorDetail error={normalizeError(status.error)} />}
    {update.error !== null && <ErrorDetail error={normalizeError(update.error)} />}
  </section>
}

function parseStatus(value: unknown, agentId: string): IdleCompactionStatus {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Error('Invalid idle Compaction status.')
  const data = value as Readonly<Record<string, unknown>>
  if (data.agent_id !== agentId || typeof data.enabled !== 'boolean' || typeof data.global_enabled !== 'boolean'
    || typeof data.revision !== 'number' || !Number.isSafeInteger(data.revision) || data.revision < 0
    || typeof data.state !== 'string' || !['disabled', 'waiting', 'running', 'succeeded', 'failed', 'superseded', 'interrupted'].includes(data.state)
    || typeof data.idle_ms !== 'number' || !Number.isSafeInteger(data.idle_ms) || data.idle_ms < 60000
    || typeof data.threshold_percent !== 'number' || !Number.isSafeInteger(data.threshold_percent) || data.threshold_percent < 1 || data.threshold_percent > 100
    || !(data.last_context_revision === null || typeof data.last_context_revision === 'number' && Number.isSafeInteger(data.last_context_revision) && data.last_context_revision >= 0)
    || !(data.last_started_at === null || typeof data.last_started_at === 'string')
    || !(data.last_finished_at === null || typeof data.last_finished_at === 'string')
    || !(data.last_error_code === null || typeof data.last_error_code === 'string')
    || !(data.last_attempt_id === null || typeof data.last_attempt_id === 'string')
    || !(data.last_attempt_usage === null || typeof data.last_attempt_usage === 'object' && !Array.isArray(data.last_attempt_usage))) {
    throw new Error('Invalid idle Compaction status.')
  }
  return data as unknown as IdleCompactionStatus
}

function route(id: string) {
  const selected = ROUTE_BY_ID.get(id)
  if (selected === undefined) throw new Error(`Missing ${id} Route Catalog entry.`)
  return selected
}

function normalizeError(error: unknown): LensApiError {
  return error instanceof LensApiError ? error : new LensApiError({ message: error instanceof Error ? error.message : 'The operation failed.' })
}
