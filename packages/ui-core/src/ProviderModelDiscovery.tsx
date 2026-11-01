import { LensApiError, ROUTE_BY_ID, type LensApiClient } from '@lens/api-client'
import type { ProviderModelCatalog } from '@lens/contracts-types'
import { queryKeys } from '@lens/domain'
import { Alert, Button, Group, ScrollArea, Stack, Text, TextInput } from '@mantine/core'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus, RefreshCw, Search } from 'lucide-react'
import { useState } from 'react'
import { ErrorDetail } from './RouteRunner.js'
import { usePreferences } from './local-preferences.js'
import { message, useMessages } from './messages.js'

export function ProviderModelDiscovery({ client, providerId, configuredIds, onSelect }: {
  readonly client: LensApiClient
  readonly providerId: string
  readonly configuredIds: readonly string[]
  readonly onSelect: (id: string) => void
}) {
  const queryClient = useQueryClient()
  const t = useMessages()
  const { language } = usePreferences()
  const locale = language === 'zh-CN' ? 'zh-CN' : 'en'
  const [filter, setFilter] = useState('')
  const [limit, setLimit] = useState(50)
  const path = { provider_id: providerId }
  const queryKey = queryKeys.route(client.scopeKey, 'CAT-01', path, {})
  const catalog = useQuery({
    queryKey,
    queryFn: ({ signal }) => client.request<ProviderModelCatalog>({ route: ROUTE_BY_ID.get('CAT-01')!, path, signal })
  })
  const refresh = useMutation({
    mutationFn: () => client.request<ProviderModelCatalog>({ route: ROUTE_BY_ID.get('CAT-02')!, path, body: {} }),
    onSuccess: response => { queryClient.setQueryData(queryKey, response); setLimit(50) }
  })
  const data = catalog.data?.data
  const matches = data?.model_ids.filter(id => id.toLocaleLowerCase().includes(filter.trim().toLocaleLowerCase())) ?? []

  return <section aria-label={t.providerModelDiscovery}>
    <Group justify="space-between" wrap="wrap">
      <Text fw={600} size="sm">{t.providerModelIds}</Text>
      <Button type="button" size="compact-sm" variant="default" leftSection={<RefreshCw size={14} />}
        loading={refresh.isPending} onClick={() => refresh.mutate()}>{t.discoverModels}</Button>
    </Group>
    {catalog.error !== null && <ErrorDetail error={normalizeError(catalog.error)} />}
    {refresh.error !== null && <ErrorDetail error={normalizeError(refresh.error)} />}
    {data !== undefined && <Stack gap="xs" mt="xs">
      <Text size="xs" c="dimmed">{data.fetched_at === null ? t.noCachedListing : message(t.lastSuccessfulListing, { time: new Date(data.fetched_at).toLocaleString(locale) })}</Text>
      {data.configuration_changed && <Alert color="yellow">{t.providerListingChanged}</Alert>}
      {data.fetched_at !== null && <>
        <Text size="xs" c="dimmed">{t.listingMissingFacts}</Text>
        <TextInput aria-label={t.filterProviderModels} placeholder={t.filterModels} leftSection={<Search size={14} />}
          value={filter} onChange={event => { setFilter(event.currentTarget.value); setLimit(50) }} />
        <ScrollArea.Autosize mah={240}>
          <Stack gap="xs">
            {matches.slice(0, limit).map(id => <Group key={id} justify="space-between" wrap="nowrap">
              <Text size="sm" style={{ overflowWrap: 'anywhere', minWidth: 0 }}>{id}</Text>
              {configuredIds.includes(id) ? <Text size="xs" c="dimmed">{t.configured}</Text>
                : <Button type="button" size="compact-xs" variant="subtle" leftSection={<Plus size={13} />} onClick={() => onSelect(id)}>{t.add}</Button>}
            </Group>)}
          </Stack>
        </ScrollArea.Autosize>
        {matches.length === 0 && <Text size="sm" c="dimmed">{t.noMatchingModelIds}</Text>}
        {matches.length > limit && <Group><Button type="button" size="compact-xs" variant="subtle" onClick={() => setLimit(value => value + 50)}>{t.showMore}</Button></Group>}
      </>}
    </Stack>}
  </section>
}

function normalizeError(error: unknown): LensApiError {
  return error instanceof LensApiError ? error : new LensApiError({ message: error instanceof Error ? error.message : 'The operation failed.' })
}
