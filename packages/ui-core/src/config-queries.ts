import { requireRoute, type LensApiClient } from '@lens/api-client'
import type { ConfigDocument, ConfigOptions } from '@lens/contracts-types'
import { useQuery } from '@tanstack/react-query'

export const CONFIG_QUERY_KEY = ['lens-settings', 'config'] as const
export const CONFIG_OPTIONS_QUERY_KEY = ['lens-settings', 'config-options'] as const

export function useConfigDocument(client: LensApiClient) {
  return useQuery({
    queryKey: CONFIG_QUERY_KEY,
    queryFn: async ({ signal }) => client.request<ConfigDocument>({ route: requireRoute('CFG-01'), signal }),
    meta: { readRoute: '/api/v1/config' }
  })
}

export function useConfigOptions(client: LensApiClient) {
  return useQuery({
    queryKey: CONFIG_OPTIONS_QUERY_KEY,
    queryFn: async ({ signal }) => client.request<ConfigOptions>({ route: requireRoute('CORE-15'), signal }),
    meta: { readRoute: '/api/v1/config/options' }
  })
}
