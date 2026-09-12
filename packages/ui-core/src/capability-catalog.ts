import { ROUTE_BY_ID, type LensApiClient, type RouteDefinition } from '@lens/api-client'
import type { CapabilityCatalogEntry, Page } from '@lens/contracts-types'
import { useQuery } from '@tanstack/react-query'

/**
 * Shared `CAP-01` Capability (tool) catalog query, used by `SettingsTools.tsx`
 * (Settings → Tools). Kept as its own module in case another view needs the same
 * data later — avoid re-duplicating the query inline (this already replaced one
 * duplication: the "API & Tools" reference page used to show this same data as a
 * second "Tools" tab, removed 2026-08-17).
 */
export function useCapabilityCatalog(
  client: LensApiClient,
  kind?: CapabilityCatalogEntry['kind']
) {
  return useQuery({
    queryKey: ['lens-reference', 'capabilities', kind ?? 'all'],
    queryFn: async ({ signal }) => client.request<Page<CapabilityCatalogEntry>>({
      route: requireRoute('CAP-01'),
      query: { limit: 100, ...(kind === undefined ? {} : { kind }) },
      signal
    }),
    meta: { readRoute: '/api/v1/capabilities' }
  })
}

function requireRoute(id: string): RouteDefinition {
  const route = ROUTE_BY_ID.get(id)
  if (route === undefined) throw new Error(`Missing ${id} Route Catalog entry.`)
  return route
}
