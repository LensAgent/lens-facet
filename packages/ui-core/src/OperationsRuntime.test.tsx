// @vitest-environment happy-dom
import { MantineProvider } from '@mantine/core'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { LensApiClient } from '@lens/api-client'
import type { RuntimeDiagnostics } from '@lens/contracts-types'
import type * as OperationPrimitives from './OperationsPrimitives.js'
import { OperationsRuntime } from './OperationsRuntime.js'

const fixture = vi.hoisted(() => ({ authorization: null as RuntimeDiagnostics['authorization'] }))
vi.mock('./OperationsPrimitives.js', async importOriginal => ({
  ...await importOriginal<typeof OperationPrimitives>(),
  useOperationQuery: (_client: unknown, route: string) => {
    const data = route === 'CORE-19' ? {
      readiness: { mode: 'full', blockers: [] }, state_revision: 12, config: {}, storage: {}, observability: {}, authorization: fixture.authorization
    } : route === 'CORE-20' ? { calls: [] }
      : route === 'CORE-21' ? { active_scopes: 0 }
        : route === 'CORE-34' ? '' : { items: [], has_more: false, next_sequence: null }
    return { data: { data }, error: null, isPending: false, isFetching: false, refetch: vi.fn() }
  }
}))

afterEach(() => { cleanup(); fixture.authorization = null })
const client = { scopeKey: 'fixture' } as LensApiClient
function draw() {
  return render(<MantineProvider><QueryClientProvider client={new QueryClient()}><OperationsRuntime client={client} /></QueryClientProvider></MantineProvider>)
}

it('renders the current Core response and distinguishes applied changes from each Executor confirmation', () => {
  fixture.authorization = { applied_revision: 42, revocations: {
    'client-one': { local: { state: 'acknowledged', epoch: 7 }, remote: { state: 'pending', epoch: 7 }, offline: { state: 'unconfirmed', epoch: 7 } }
  } }
  draw()
  expect(screen.getByText('Core applied authorization revision').nextElementSibling?.textContent).toBe('42')
  expect(screen.getByText(/Executor confirmation is reported separately/)).not.toBeNull()
  const confirmations = within(screen.getByRole('list', { name: 'Executor revocation confirmations' }))
  expect(confirmations.getByText('acknowledged')).not.toBeNull()
  expect(confirmations.getByText('pending')).not.toBeNull()
  expect(confirmations.getByText('unconfirmed')).not.toBeNull()
  expect(confirmations.getAllByText('Policy revision 7')).toHaveLength(3)
  expect(screen.getByText('Runtime operations')).not.toBeNull()
  expect(screen.getByText('Storage')).not.toBeNull()
})

it('reports unavailable or absent revocation data without claiming Executor confirmation', () => {
  const view = draw()
  expect(screen.getByText('Authorization status is unavailable.')).not.toBeNull()
  view.unmount()
  fixture.authorization = { applied_revision: 0, revocations: {} }
  draw()
  expect(screen.getByText('No Executor revocations recorded.')).not.toBeNull()
  expect(screen.queryByText('acknowledged')).toBeNull()
})
