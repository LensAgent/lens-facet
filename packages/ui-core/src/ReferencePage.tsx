import { ROUTES, type HttpMethod } from '@lens/api-client'
import { CONTRACT_METADATA } from '@lens/contracts-types'
import { Input, NativeSelect, Table } from '@mantine/core'
import { Search } from 'lucide-react'
import { useMemo, useState } from 'react'
import { EmptyState, MethodBadge, StatusBadge } from './presentation.js'

/**
 * API reference page — read-only list of all explicit HTTP Routes (`ROUTES` from
 * `@lens/api-client`, `packages/api-client/src/routes.ts`), verified 2026-08-16
 * against the real `lens-core` backend (`apps/server/src/http/server.ts` in
 * `lens-core-u-xiaoqing`, 74 distinct literal registrations + 3 registered via a
 * template-literal loop for `/api/v1/calls/:call_id/{approve,reject,cancel}`,
 * matching `CONTRACT_METADATA.explicit_route_count` exactly).
 *
 * The Capability (tool) catalog used to be a second tab here, duplicating
 * Settings → Tools (`SettingsTools.tsx`, formerly "Plugins") — removed 2026-08-17
 * to avoid showing the same `CAP-01` data in two places. Settings → Tools is now
 * the only place for it.
 *
 * This page does not call any write Route and does not duplicate the generic
 * ad hoc Route Runner (`RouteRunner.tsx`) — it's a browsable reference, not an
 * execution console.
 */
export function ReferencePage() {
  const [search, setSearch] = useState('')
  const [method, setMethod] = useState<HttpMethod | 'ALL'>('ALL')
  const visible = useMemo(() => ROUTES.filter((route) => {
    const needle = search.trim().toLowerCase()
    return (method === 'ALL' || route.method === method)
      && (needle.length === 0 || `${route.id} ${route.title} ${route.path} ${route.description}`.toLowerCase().includes(needle))
  }), [method, search])

  return (
    <section className="reference-page">
      <header className="reference-page__header">
        <div>
          <h2>API Reference</h2>
          <p>{CONTRACT_METADATA.explicit_route_count} Routes registered by lens-core; the catalog also carries {CONTRACT_METADATA.required_route_count} required target Route.</p>
        </div>
      </header>
      <div className="reference-section">
        <div className="reference-toolbar">
          <Input
            aria-label="Search Routes"
            className="reference-search"
            leftSection={<Search size={14} />}
            type="search"
            placeholder="Search by ID, path or description"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          <NativeSelect className="reference-method-filter" value={method} onChange={(event) => setMethod(event.target.value as HttpMethod | 'ALL')}>
            <option value="ALL">All methods</option>
            <option value="GET">GET</option>
            <option value="POST">POST</option>
            <option value="PUT">PUT</option>
            <option value="PATCH">PATCH</option>
            <option value="DELETE">DELETE</option>
          </NativeSelect>
          <span className="reference-toolbar__count">
            {visible.length} / {ROUTES.length} · contract {CONTRACT_METADATA.contract_version}
          </span>
        </div>
        <Table.ScrollContainer minWidth={704}>
          <Table highlightOnHover stickyHeader striped withTableBorder>
            <thead>
            <tr><th>ID</th><th>Method</th><th>Path</th><th>Area</th><th>Availability</th><th>Description</th></tr>
            </thead>
            <tbody>
              {visible.map((route) => (
                <tr key={route.id}>
                  <td><code>{route.id}</code></td>
                  <td><MethodBadge method={route.method} /></td>
                  <td><code>{route.path}</code></td>
                  <td>{route.area}</td>
                  <td><StatusBadge tone={route.availability === 'registered' ? 'success' : 'warning'}>{route.availability}</StatusBadge></td>
                  <td>{route.description}</td>
                </tr>
              ))}
            </tbody>
          </Table>
          {visible.length === 0 && <EmptyState>No Routes match your search.</EmptyState>}
        </Table.ScrollContainer>
      </div>
    </section>
  )
}
