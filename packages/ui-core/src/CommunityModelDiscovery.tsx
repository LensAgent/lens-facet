import { LensApiError, ROUTE_BY_ID, type LensApiClient } from '@lens/api-client'
import type { CommunityModelCatalog } from '@lens/contracts-types'
import { queryKeys } from '@lens/domain'
import { Alert, Button, Group, ScrollArea, Stack, Text, TextInput } from '@mantine/core'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus, RefreshCw, Search } from 'lucide-react'
import { useState } from 'react'
import { ErrorDetail } from './RouteRunner.js'
import { usePreferences } from './local-preferences.js'
import { message, useMessages } from './messages.js'

export function useCommunityModelCatalog(client: LensApiClient, providerId: string, enabled: boolean) {
  const path = { provider_id: providerId }
  return useQuery({
    queryKey: queryKeys.route(client.scopeKey, 'CAT-03', path, {}),
    queryFn: ({ signal }) => client.request<CommunityModelCatalog>({ route: ROUTE_BY_ID.get('CAT-03')!, path, signal }),
    enabled
  })
}

export function CommunityModelDiscovery({ client, providerId, configuredIds, onSelect, catalog }: {
  readonly client: LensApiClient
  readonly providerId: string
  readonly configuredIds: readonly string[]
  readonly onSelect: (id: string) => void
  readonly catalog: ReturnType<typeof useCommunityModelCatalog>
}) {
  const queryClient = useQueryClient()
  const t = useMessages()
  const { language } = usePreferences()
  const locale = language === 'zh-CN' ? 'zh-CN' : 'en'
  const [sourceOverride, setSourceOverride] = useState<string | null>(null)
  const [filter, setFilter] = useState('')
  const [limit, setLimit] = useState(50)
  const path = { provider_id: providerId }
  const data = catalog.data?.data
  const source = sourceOverride ?? data?.source_provider_id ?? ''
  const refresh = useMutation({
    mutationFn: () => client.request<CommunityModelCatalog>({ route: ROUTE_BY_ID.get('CAT-04')!, path, body: { source_provider_id: source.trim() } }),
    onSuccess: response => {
      queryClient.setQueryData(queryKeys.route(client.scopeKey, 'CAT-03', path, {}), response)
      setSourceOverride(null)
      setLimit(50)
    }
  })
  const matches = data?.models.filter(item => item.model_id.toLocaleLowerCase().includes(filter.trim().toLocaleLowerCase())) ?? []

  return <section aria-label={t.communityModelMetadata}>
    <Text fw={600} size="sm">{t.communityCatalog}</Text>
    <Text size="xs" c="dimmed">{t.communityReported}</Text>
    <Group align="end" wrap="wrap" mt="xs">
      <TextInput label={t.catalogProviderId} value={source} onChange={event => setSourceOverride(event.currentTarget.value)} />
      <Button type="button" variant="default" leftSection={<RefreshCw size={14} />} loading={refresh.isPending}
        disabled={!source.trim()} onClick={() => refresh.mutate()}>{t.fetchMetadata}</Button>
    </Group>
    {catalog.error !== null && <ErrorDetail error={normalizeError(catalog.error)} />}
    {refresh.error !== null && <ErrorDetail error={normalizeError(refresh.error)} />}
    {data !== undefined && <Stack gap="xs" mt="xs">
      <Text size="xs" c="dimmed">{data.fetched_at === null ? t.noCachedCommunity
        : message(t.communitySourceRetrieved, { source: data.source_provider_id ?? '', time: new Date(data.fetched_at).toLocaleString(locale) })}</Text>
      {data.configuration_changed && <Alert color="yellow">{t.communityConfigurationChanged}</Alert>}
      {data.fetched_at !== null && <>
        <TextInput aria-label={t.filterCommunityModels} placeholder={t.filterModels} leftSection={<Search size={14} />}
          value={filter} onChange={event => { setFilter(event.currentTarget.value); setLimit(50) }} />
        <ScrollArea.Autosize mah={240}>
          <Stack gap="xs">
            {matches.slice(0, limit).map(item => <Group key={item.model_id} justify="space-between" wrap="nowrap">
              <div style={{ minWidth: 0, overflowWrap: 'anywhere' }}><Text size="sm">{item.model_id}</Text>
                <Text size="xs" c="dimmed">{message(t.tokenCount, { count: item.context_window_tokens.toLocaleString(locale) })}</Text></div>
              {configuredIds.includes(item.model_id) ? <Text size="xs" c="dimmed">{t.configured}</Text>
                : <Button type="button" size="compact-xs" variant="subtle" leftSection={<Plus size={13} />} onClick={() => onSelect(item.model_id)}>{t.add}</Button>}
            </Group>)}
          </Stack>
        </ScrollArea.Autosize>
        {matches.length === 0 && <Text size="sm" c="dimmed">{t.noMatchingMetadata}</Text>}
        {matches.length > limit && <Group><Button type="button" size="compact-xs" variant="subtle" onClick={() => setLimit(value => value + 50)}>{t.showMore}</Button></Group>}
      </>}
    </Stack>}
  </section>
}

function normalizeError(error: unknown): LensApiError {
  return error instanceof LensApiError ? error : new LensApiError({ message: error instanceof Error ? error.message : 'The operation failed.' })
}
