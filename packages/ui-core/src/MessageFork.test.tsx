// @vitest-environment happy-dom
import { LensApiError, type LensApiClient, type RequestInput } from '@lens/api-client'
import type { AgentSummary, ContextItemSummary } from '@lens/contracts-types'
import { navigation } from '@lens/domain'
import { MantineProvider } from '@mantine/core'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { MessageFork } from './MessageFork.js'

const initialNavigation = { ...navigation() }
const queries: QueryClient[] = []
afterEach(() => { cleanup(); for (const query of queries.splice(0)) query.clear(); navigation().hydrate(initialNavigation) })

const agent = { agent_id: 'agent-source', name: 'Source', project_id: 'project-one', task_id: 'task-one',
  aggregate_session_id: 'session-one', parent_agent_id: null } as AgentSummary
const item = { context_item_id: 'context-old', source_id: 'message-old', agent_id: agent.agent_id,
  turn_group_id: 'turn-old', turn_group_state: 'COMPLETE', turn_group_locked: false, visible: true,
  session_id: 'session-one', ordinal: 0, kind: 'message', created_at: '2026-01-01T00:00:00Z', revision: 0 } as ContextItemSummary

function setup(options: { readonly selectedAgent?: string | null; readonly boundary?: Partial<ContextItemSummary>; readonly fork?: Partial<AgentSummary>; readonly failFork?: boolean | (() => boolean); readonly forkError?: LensApiError; readonly beforeBoundary?: () => Promise<void>; readonly beforeFork?: () => Promise<void> } = {}) {
  navigation().hydrate({ surface: 'task', projectId: 'project-one', taskId: 'task-one', sessionId: 'session-one', agentId: options.selectedAgent ?? null })
  const query = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  queries.push(query)
  const request = vi.fn(async (input: RequestInput) => {
    if (input.route.id === 'AG-01') return { data: { session: { context_revision: 17 } } }
    if (input.route.id === 'CORE-01') { await options.beforeBoundary?.(); return { data: { ...item, ...options.boundary } } }
    if (input.route.id === 'CTX-14') {
      await options.beforeFork?.()
      if (typeof options.failFork === 'function' ? options.failFork() : options.failFork) throw new LensApiError({ code: 'FORK_SOURCE_CHANGED', message: 'The source changed.' })
      if (options.forkError !== undefined) throw options.forkError
      return { data: { ...agent, agent_id: 'agent-fork', aggregate_session_id: 'session-fork', ...options.fork } }
    }
    throw new Error(`Unexpected route ${input.route.id}`)
  })
  const client = { scopeKey: 'fixture-project-one', projectId: 'project-one', request } as unknown as LensApiClient
  const draw = (target: ContextItemSummary = item) => <MantineProvider><QueryClientProvider client={query}>
    <MessageFork client={client} agent={agent} item={target} />
  </QueryClientProvider></MantineProvider>
  return { request, client, draw }
}

async function openAndSubmit() {
  fireEvent.click(screen.getByRole('button', { name: 'Fork through this turn' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Create fork' }))
}

it('offers a Fork only for an explicitly complete and unlocked group', () => {
  const f = setup()
  const view = render(f.draw({ ...item, turn_group_state: 'OPEN' }))
  expect(screen.queryByRole('button', { name: 'Fork through this turn' })).toBeNull()
  view.rerender(f.draw({ ...item, turn_group_locked: true }))
  expect(screen.queryByRole('button', { name: 'Fork through this turn' })).toBeNull()
  view.rerender(f.draw({ ...item, turn_group_state: undefined } as unknown as ContextItemSummary))
  expect(screen.queryByRole('button', { name: 'Fork through this turn' })).toBeNull()
  view.rerender(f.draw())
  expect(screen.getByRole('button', { name: 'Fork through this turn' })).not.toBeNull()
})

it('reads the current revision and actual boundary before opening the returned root Session', async () => {
  const f = setup()
  render(f.draw())
  await openAndSubmit()
  await waitFor(() => expect(navigation().sessionId).toBe('session-fork'))
  expect(navigation().agentId).toBe('agent-fork')
  expect(f.request.mock.calls.map(([input]) => input.route.id)).toEqual(['AG-01', 'CORE-01', 'CTX-14'])
  expect(f.request.mock.calls[1]?.[0].path).toEqual({ context_item_id: 'context-old' })
  expect(f.request.mock.calls[2]?.[0].body).toEqual({ through_turn_group_id: 'turn-old', expected_context_revision: 17, name: 'Source fork' })
})

it('selects a child fork in the existing Session', async () => {
  const f = setup({ selectedAgent: 'agent-source', fork: { aggregate_session_id: 'session-one', parent_agent_id: 'parent' } })
  render(f.draw())
  await openAndSubmit()
  await waitFor(() => expect(navigation().agentId).toBe('agent-fork'))
  expect(navigation().sessionId).toBe('session-one')
})

it('does not retry or navigate after a revision conflict', async () => {
  const f = setup({ failFork: true })
  render(f.draw())
  await openAndSubmit()
  expect(await screen.findByText('The source changed.')).not.toBeNull()
  expect(screen.getByText(/Refresh the source object/)).not.toBeNull()
  expect(f.request.mock.calls.filter(([input]) => input.route.id === 'CTX-14')).toHaveLength(1)
  expect(navigation().sessionId).toBe('session-one')
})

it('allows an explicit retry after a conflict using freshly read state', async () => {
  let conflict = true
  const f = setup({ failFork: () => conflict })
  render(f.draw())
  await openAndSubmit()
  await screen.findByText('The source changed.')
  conflict = false
  fireEvent.click(screen.getByRole('button', { name: 'Create fork' }))
  await waitFor(() => expect(navigation().sessionId).toBe('session-fork'))
  expect(f.request.mock.calls.map(([input]) => input.route.id)).toEqual(['AG-01', 'CORE-01', 'CTX-14', 'AG-01', 'CORE-01', 'CTX-14'])
})

it.each([
  new LensApiError({ code: 'CLIENT_TIMEOUT', message: 'Timed out.' }),
  new LensApiError({ code: 'CLIENT_RESPONSE_INVALID', httpStatus: 201, message: 'Invalid response.' })
])('reports an unknown outcome when the creation response cannot be read', async forkError => {
  const f = setup({ forkError })
  render(f.draw())
  await openAndSubmit()
  expect(await screen.findByText(/A Fork may have been created/)).not.toBeNull()
  expect(f.request.mock.calls.filter(([input]) => input.route.id === 'CTX-14')).toHaveLength(1)
  expect(navigation().sessionId).toBe('session-one')
})

it('refuses a changed or locked boundary before creating an Agent', async () => {
  const f = setup({ boundary: { turn_group_locked: true } })
  render(f.draw())
  await openAndSubmit()
  expect(await screen.findByText(/no longer an available Fork boundary/)).not.toBeNull()
  expect(f.request.mock.calls.some(([input]) => input.route.id === 'CTX-14')).toBe(false)
  expect(navigation().sessionId).toBe('session-one')
})

it('does not create a Fork after the user switches projects while a boundary is loading', async () => {
  let release!: () => void
  const wait = new Promise<void>(resolve => { release = resolve })
  const f = setup({ beforeBoundary: () => wait })
  render(f.draw())
  await openAndSubmit()
  await waitFor(() => expect(f.request.mock.calls.some(([input]) => input.route.id === 'CORE-01')).toBe(true))
  navigation().openTask('project-two', 'task-two', 'session-two')
  release()
  expect(await screen.findByText(/no longer an available Fork boundary/)).not.toBeNull()
  expect(f.request.mock.calls.some(([input]) => input.route.id === 'CTX-14')).toBe(false)
  expect(navigation().projectId).toBe('project-two')
})

it('sends only one request when submit is repeated before the first read returns', async () => {
  let release!: () => void
  const wait = new Promise<void>(resolve => { release = resolve })
  const f = setup({ beforeBoundary: () => wait })
  render(f.draw())
  fireEvent.click(screen.getByRole('button', { name: 'Fork through this turn' }))
  const button = await screen.findByRole('button', { name: 'Create fork' })
  fireEvent.click(button)
  fireEvent.submit(button.closest('form')!)
  release()
  await waitFor(() => expect(navigation().sessionId).toBe('session-fork'))
  expect(f.request.mock.calls.filter(([input]) => input.route.id === 'CTX-14')).toHaveLength(1)
})

it('does not navigate away from a different Session after a successful request returns', async () => {
  let release!: () => void
  const wait = new Promise<void>(resolve => { release = resolve })
  const f = setup({ beforeFork: () => wait })
  render(f.draw())
  await openAndSubmit()
  await waitFor(() => expect(f.request.mock.calls.some(([input]) => input.route.id === 'CTX-14')).toBe(true))
  navigation().openTask('project-one', 'task-one', 'session-other')
  release()
  await waitFor(() => expect((screen.getByRole('button', { name: 'Create fork' }) as HTMLButtonElement).disabled).toBe(false))
  expect(navigation().sessionId).toBe('session-other')
})
