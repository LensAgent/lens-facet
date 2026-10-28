// @vitest-environment happy-dom
import { MantineProvider } from '@mantine/core'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { LensApiClient } from '@lens/api-client'
import { AuditEvent, TaskAuditPanel } from './TaskAuditPanel.js'
import type * as OperationPrimitives from './OperationsPrimitives.js'

const state = vi.hoisted(() => ({ trusted: true, error: null as Error | null, calls: [] as { route: string; path: unknown; query: Record<string, unknown> }[] }))
vi.mock('./CreateRemoteProject.js', () => ({ useExecutors: () => ({ data: { data: { items: [{ executor_id: 'remote', name: 'Server', default_workspace_path: null }] } } }) }))
vi.mock('./OperationsPrimitives.js', async importOriginal => ({
  ...await importOriginal<typeof OperationPrimitives>(),
  useOperationQuery: (_client: unknown, route: string, path = {}, query: Record<string, unknown> = {}) => {
    state.calls.push({ route, path, query })
    if (route === 'ACCESS-01') return { data: { data: { permissions: state.trusted ? ['runtime.manage'] : [] } }, error: null, isFetching: false }
    return { data: state.error ? undefined : { data: { items: [], next_cursor: query.cursor ? null : 'page-two',
      coverage: { completeness: 'partial', incomplete_tail: true }, ordering: 'segment_filename_then_sequence', integrity: 'local_hash_chains_checked' } },
    error: state.error, isFetching: false, refetch: vi.fn() }
  }
}))
afterEach(() => { cleanup(); state.trusted = true; state.error = null; state.calls = [] })
const client = { scopeKey: 'project-one' } as LensApiClient
const draw = () => render(<MantineProvider><TaskAuditPanel client={client} taskId="task-one" /></MantineProvider>)

describe('Task audit', () => {
  it('shows partial coverage, incomplete tails and resets paging when switching sources', async () => {
    draw()
    expect(screen.getByText('Not a complete enterprise audit')).not.toBeNull()
    expect(screen.getByText(/incomplete log tail was excluded/)).not.toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Next page' }))
    await waitFor(() => expect(state.calls.at(-1)?.query.cursor).toBe('page-two'))
    fireEvent.change(screen.getByRole('combobox', { name: 'Audit source' }), { target: { value: 'executor' } })
    await waitFor(() => expect(state.calls.at(-1)?.query.source).toBe('executor'))
    expect(state.calls.at(-1)?.query.cursor).toBeUndefined()
    expect(screen.getByText(/requesting declared Core client only/)).not.toBeNull()
  })
  it('explains credential requirements and does not present errors as empty history', () => {
    state.trusted = false
    state.error = new Error('Remote audit unavailable')
    draw()
    expect(screen.getByText(/Audit access requires runtime management/)).not.toBeNull()
    expect(screen.getByText(/Audit history is unavailable, not empty/)).not.toBeNull()
    expect(screen.queryByText(/No matching records returned/)).toBeNull()
  })
  it('renders denial reasons and payload evidence without implying a whole-document version', () => {
    render(<MantineProvider><ul><AuditEvent event={{ event_type: 'resource_denied', source: 'executor_observed',
      reason_code: 'RESOURCE_OUTSIDE_WORKSPACE', requested_path: '<script>example</script>',
      evidence: { evidence_id: 'evidence-one', content_sha256: 'abcd', scope: 'returned_text', returned_bytes: 12,
        offset: 0, next_offset: 12, complete: true } }} /></ul></MantineProvider>)
    expect(screen.getByText('Reason: RESOURCE_OUTSIDE_WORKSPACE')).not.toBeNull()
    expect(screen.getByText('evidence-one')).not.toBeNull()
    expect(screen.getByText(/not an immutable whole-document version/)).not.toBeNull()
    expect(document.querySelector('script')).toBeNull()
  })
})
