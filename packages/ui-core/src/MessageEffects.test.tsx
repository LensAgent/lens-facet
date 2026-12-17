// @vitest-environment happy-dom
import type { LensApiClient, RequestInput } from '@lens/api-client'
import { MantineProvider } from '@mantine/core'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { MessageEffects } from './MessageEffects.js'

const queries: QueryClient[] = []
afterEach(() => { cleanup(); for (const query of queries.splice(0)) query.clear() })

function draw(inventory: 'recorded_calls' | 'unlinked_context' = 'recorded_calls') {
  const item = { call_id: 'call-file', workspace_id: 'workspace-one', capability_id: 'edit_file', effect: 'workspace_write',
    state: 'TERMINAL', outcome: 'success', outcome_unknown: false, parent_call_id: null, revision: 1, step_ordinal: 0, classification: 'file_candidate' }
  const request = vi.fn(async (input: RequestInput) => {
    if (input.route.id === 'CALL-08') return { data: {
      calls: [{ call_id: 'call-file', found: true, status: 'COMMITTED', paths: ['file.txt'] }],
      ...((input.body as { preview_path?: string }).preview_path ? { preview: { path: 'file.txt', before_hash: 'a', after_hash: 'b',
        before_text: 'first', after_text: 'second', before_exists: true, after_exists: true, binary: false, truncated: false } } : {}) } }
    expect(input.route.id).toBe('CTX-17')
    expect(input.path).toEqual({ agent_id: 'agent-one', turn_group_id: 'turn-one' })
    const second = input.query?.cursor === 'next-page'
    return { data: { turn_group_id: 'turn-one', group_state: 'OPEN', group_kind: 'turn', context_revision: 4,
      active_run: true, inventory, items: inventory === 'unlinked_context' ? [] : second
        ? [{ ...item, call_id: 'call-unknown', capability_id: 'run_command', effect: 'full', outcome: 'failed', classification: 'unknown' }] : [item],
      next_cursor: inventory === 'unlinked_context' || second ? null : 'next-page', collection_revision: 5 } }
  })
  const query = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  queries.push(query)
  render(<MantineProvider><QueryClientProvider client={query}><MessageEffects client={{ request, scopeKey: 'fixture' } as unknown as LensApiClient}
    agentId="agent-one" turnGroupId="turn-one" /></QueryClientProvider></MantineProvider>)
  return { request }
}

it('shows uncertainty and loads additional recorded calls only on request', async () => {
  const fixture = draw()
  expect(fixture.request).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Recorded turn effects' }))
  expect(await screen.findByText('File history candidate')).not.toBeNull()
  expect(screen.getByText(/active run/)).not.toBeNull()
  expect(screen.getByText(/require a history preview/)).not.toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Show more' }))
  expect(await screen.findByText('Outcome uncertain')).not.toBeNull()
  expect(screen.getByText('run_command')).not.toBeNull()
  await waitFor(() => expect(fixture.request).toHaveBeenCalledTimes(2))
})

it('does not claim an empty inventory when copied context has no linked calls', async () => {
  draw('unlinked_context')
  fireEvent.click(screen.getByRole('button', { name: 'Recorded turn effects' }))
  expect(await screen.findByText(/without linked execution records/)).not.toBeNull()
  expect(screen.queryByText('No non-read-only Calls are recorded for this turn.')).toBeNull()
})

it('previews file history only after all recorded pages are loaded', async () => {
  const fixture = draw()
  fireEvent.click(screen.getByRole('button', { name: 'Recorded turn effects' }))
  await screen.findByText('File history candidate')
  expect(screen.queryByRole('button', { name: /Preview file history for/ })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Show more' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Preview file history for Workspace workspace-one' }))
  const file = await screen.findByRole('button', { name: 'file.txt' })
  expect(fixture.request.mock.calls.at(-1)?.[0].body).toEqual({ call_ids: ['call-file'] })
  fireEvent.click(file)
  const diff = await screen.findByLabelText('File differences')
  expect(diff.querySelector('.file-history__removed')?.textContent).toBe('first\n')
  expect(diff.querySelector('.file-history__added')?.textContent).toBe('second')
  expect(fixture.request.mock.calls.at(-1)?.[0].body).toEqual({ call_ids: ['call-file'], preview_path: 'file.txt' })
  expect(fixture.request.mock.calls.every(([input]) => ['CTX-17', 'CALL-08'].includes(input.route.id))).toBe(true)
})
