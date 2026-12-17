// @vitest-environment happy-dom
import { MantineProvider } from '@mantine/core'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { LensApiClient, RequestInput } from '@lens/api-client'
import { connectionStore, queryKeys } from '@lens/domain'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ChatView } from './ChatView.js'
import { SessionTabContent } from './SessionSidePanel.js'
import { captureMessageAnchor, messageWindow, restoreMessageAnchor } from './chat-window.js'

vi.mock('./AgentPlanPanel.js', () => ({ AgentPlanPanel: () => null }))
afterEach(cleanup)

function item(index: number) {
  return { context_item_id: `context-${index}`, source_id: `message-${index}`, kind: 'message', visible: true, ordinal: index }
}

describe('message windows', () => {
  it('bounds rendering while retaining loaded data and a stable older anchor', () => {
    const items = Array.from({ length: 1000 }, (_, index) => item(index))
    expect(messageWindow(items, null, false).items).toEqual(items.slice(900))
    const older = messageWindow(items, 'context-400', false)
    expect(older.items).toEqual(items.slice(400, 500))
    expect(messageWindow([...items, item(1000)], 'context-400', false).items).toEqual(older.items)
    expect(messageWindow([item(-1), ...items], 'context-400', false).items).toEqual(older.items)
    expect(messageWindow(items, null, true).items).toHaveLength(1000)
    expect(items).toHaveLength(1000)
  })

  it('restores the actual visible message offset after variable-height older rows are inserted', () => {
    const container = document.createElement('div')
    const row = document.createElement('article')
    row.dataset.contextItemId = 'stable'
    container.append(row)
    container.scrollTop = 200
    vi.spyOn(container, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 100, 100, 400))
    const measure = vi.spyOn(row, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 90, 100, 80))
    const anchor = captureMessageAnchor(container)
    measure.mockReturnValue(new DOMRect(0, 210, 100, 80))
    expect(restoreMessageAnchor(container, anchor)).toBe(true)
    expect(container.scrollTop).toBe(320)
    row.remove()
    expect(restoreMessageAnchor(container, anchor)).toBe(false)
  })
})

function page(high: number, low: number, cursor: string | null) {
  return { items: Array.from({ length: high - low + 1 }, (_, index) => item(high - index)), next_cursor: cursor, collection_revision: '1' }
}

function fixture(assistantMessages: readonly number[] = [], unavailableMessages = new Set<string>()) {
  connectionStore.setState({ phase: 'synced' })
  const query = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity }, mutations: { retry: false } } })
  const contextKey = (agentId: string) => queryKeys.route('fixture', 'CTX-01', { agent_id: agentId }, { limit: 100, direction: 'backward' })
  query.setQueryData(contextKey('first'), { pages: [{ data: page(300, 201, 'older') }, { data: page(200, 101, 'oldest') }], pageParams: [undefined, 'older'] })
  query.setQueryData(contextKey('second'), { pages: [{ data: page(100, 1, null) }], pageParams: [undefined] })
  const request = vi.fn(async (input: RequestInput) => {
    let data: unknown
    switch (input.route.id) {
      case 'AG-01': data = { agent: { aggregate_session_id: null, model_reference: null }, session: { context_revision: 0 }, active_run: null }; break
      case 'CORE-15': data = { models: [], model_profiles: [] }; break
      case 'CORE-02': data = { active_step_id: null, error: null }; break
      case 'AG-03': data = { ok: true }; break
      case 'AG-04': throw new Error('Retry conflict')
      case 'HIST-01': case 'CALL-01': case 'TASK-01': data = { items: [], next_cursor: null, collection_revision: '1' }; break
      case 'CTX-01': data = page(100, 1, null); break
      case 'CORE-06': data = { items: (input.body as { message_ids: string[] }).message_ids.filter(id => !unavailableMessages.has(id)).map(messageId => ({
        message_id: messageId, role: assistantMessages.includes(Number(messageId.slice('message-'.length))) ? 'assistant' : 'user', body_text: `Message ${messageId.slice('message-'.length)}`
      })), missing_ids: [...unavailableMessages] }; break
      default: throw new Error(`Unexpected route ${input.route.id}`)
    }
    return { data, correlationId: null, status: 200, durationMs: 0, headers: {} }
  })
  const client = { scopeKey: 'fixture', request } as unknown as LensApiClient
  const draw = (agentId: string, sessionWaiting = false) => <MantineProvider><QueryClientProvider client={query}>
    <ChatView client={client} agentId={agentId} agents={[]} sessionWaiting={sessionWaiting} configureModel={() => undefined} onSwitchAgent={() => undefined} onSwitchSession={() => undefined} />
  </QueryClientProvider></MantineProvider>
  return { query, request, contextKey, draw }
}

describe('ChatView window navigation', () => {
  it('keeps pending approvals beside the draft, oldest first, even while viewing older messages', async () => {
    const f = fixture()
    const key = queryKeys.route('fixture', 'CALL-01', {}, { state: 'WAITING', limit: 50 })
    const view = render(f.draw('first'))
    fireEvent.click(await screen.findByText('Earlier messages'))
    const input = screen.getByLabelText('Message Lens')
    fireEvent.input(input, { target: { value: 'unfinished draft' } })
    const older = { agent_id: 'first', call_id: 'older', state: 'WAITING', wait_reason: 'user_input', revision: 4,
      capability_id: 'edit_file', requested_capability: 'edit_file', user_prompt: { kind: 'policy_approval', question: 'Allow edit?' } }
    const newer = { ...older, call_id: 'newer', user_prompt: { ...older.user_prompt, question: 'Allow next edit?' } }
    const foreign = { ...older, call_id: 'foreign', agent_id: 'second' }
    const detail = queryKeys.route('fixture', 'CALL-03', { call_id: 'older' }, {})
    f.query.setQueryData([...detail, 'approval', 4], { args: { path: 'report.txt' }, workspace: null })
    await act(async () => { f.query.setQueryData(key, { data: { items: [newer, older, foreign] } }) })
    const card = await screen.findByRole('dialog', { name: 'Permission request' })
    expect(card.closest('.composer-wrap')).toBeTruthy()
    expect(card.textContent).toContain('Allow edit?')
    expect(card.textContent).toContain('report.txt')
    expect(card.textContent).toContain('Pending approval · 2')
    expect(screen.queryByText('Allow next edit?')).toBeNull()
    expect(screen.getByLabelText('Message Lens')).toBe(input)
    expect((input as HTMLTextAreaElement).value).toBe('unfinished draft')
    await act(async () => { f.query.setQueryData(key, { data: { items: [newer, foreign] } }) })
    expect(await screen.findByText('Allow next edit?')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Reject' }))
    await waitFor(() => expect(f.request.mock.calls.find(([input]) => input.route.id === 'CALL-07')?.[0]).toMatchObject({
      path: { call_id: 'newer' }, body: { expected_revision: 4, answer: 'reject' }
    }))
    view.unmount()
    f.query.clear()
  })

  it('shows withdrawn and queued messages in history without rendering run rows as messages', async () => {
    const f = fixture()
    const base = { entity_type: 'message', state: 'user', agent_name: 'Reviewer', parent_agent_id: null, created_at: '2026-01-01T00:00:00Z' }
    const client = { scopeKey: 'fixture', request: async ({ route }: RequestInput) => ({ data: route.id === 'CORE-30'
      ? { items: [{ ...base, id: 'red', content: 'RED', pending_status: 'cancelled' },
        { ...base, id: 'gold', content: 'GOLD', pending_status: 'queued' },
        { ...base, id: 'context', purpose: 'runtime_context', content: 'Environment details' },
        { ...base, id: 'ask', state: 'assistant', content: '', tool_names: ['ask_user'] },
        { ...base, id: 'run', entity_type: 'run', state: 'RUNNING', content: null }], next_cursor: null }
      : { agents: [], agent_sessions: [], steps: [], calls: [], runs: [] } }) } as unknown as LensApiClient
    const view = render(<MantineProvider><QueryClientProvider client={f.query}>
      <SessionTabContent client={client} sessionId="session" activeAgentId="second" tab="trace" />
    </QueryClientProvider></MantineProvider>)
    fireEvent.click(screen.getByText('Messages'))
    expect((await screen.findByText('RED')).closest('article')?.textContent).toContain('Withdrawn')
    expect(screen.getByText('GOLD').closest('article')?.textContent).toContain('Queued')
    expect(screen.getByText('Environment snapshot').closest('article')?.textContent).toContain('system')
    expect(screen.getByText('Tool calls · ask_user')).toBeTruthy()
    expect(view.container.querySelectorAll('.session-timeline-entry')).toHaveLength(4)
    view.unmount()
    f.query.clear()
  })

  it('excludes runtime snapshots from chat counts and message batches without changing Context', async () => {
    const f = fixture([3])
    const items = [item(3), { ...item(2), metadata: { purpose: 'runtime_context' } }, item(1)]
    f.query.setQueryData(f.contextKey('first'), { pages: [{ data: { items, next_cursor: null } }], pageParams: [undefined] })
    const view = render(f.draw('first'))
    await screen.findByText('Message 3')
    expect(screen.getByText('Message 1')).toBeTruthy()
    expect(screen.getAllByRole('article')).toHaveLength(2)
    expect(f.request.mock.calls.find(([input]) => input.route.id === 'CORE-06')?.[0].body)
      .toEqual({ message_ids: ['message-1', 'message-3'] })
    expect(items).toHaveLength(3)
    view.unmount()
    f.query.clear()
  })

  it.each([false, true])('sends the selected background cancellation option (%s) for the active Run', async cancelBackground => {
    const f = fixture()
    const run = { run_id: 'current', status: 'RUNNING', error_code: null, revision: 2 }
    f.query.setQueryData(queryKeys.route('fixture', 'AG-01', { agent_id: 'second' }, {}), {
      data: { agent: { aggregate_session_id: null, model_reference: null }, session: { context_revision: 0 }, active_run: run }
    })
    const view = render(f.draw('second'))
    fireEvent.click(await screen.findByRole('button', { name: 'Stop' }))
    const name = cancelBackground ? 'Stop run and background calls' : 'Stop run only'
    fireEvent.click(await screen.findByRole('menuitem', { name }))
    await waitFor(() => expect(f.request.mock.calls.find(([input]) => input.route.id === 'AG-03')?.[0]).toMatchObject({
      path: { agent_id: 'second' }, body: { run_id: 'current', expected_revision: 2, cancel_background: cancelBackground }
    }))
    view.unmount()
    f.query.clear()
  })

  it('shows a pending prompt on the active step before the run summary refreshes', async () => {
    const f = fixture()
    const run = { run_id: 'current', status: 'RUNNING', error_code: null, revision: 2 }
    f.query.setQueryData(queryKeys.route('fixture', 'AG-01', { agent_id: 'second' }, {}), {
      data: { agent: { aggregate_session_id: null, model_reference: null }, session: { context_revision: 0 }, active_run: run }
    })
    f.query.setQueryData(queryKeys.route('fixture', 'CORE-02', { run_id: 'current' }, {}), { data: { active_step_id: 'active' } })
    const calls = queryKeys.route('fixture', 'CALL-01', {}, { state: 'WAITING', limit: 50 })
    const waiting = { agent_id: 'second', call_id: 'nested', step_id: 'active', state: 'WAITING', wait_reason: 'user_input',
      requested_capability: 'ask_user', user_prompt: { question: 'Continue?' } }
    f.query.setQueryData(calls, { data: { items: [waiting] } })
    const view = render(f.draw('second'))
    const status = () => view.container.querySelector('.run-status-bar__identity strong')?.textContent
    await waitFor(() => expect(status()).toBe('RUNNING'))
    view.rerender(f.draw('second', true))
    await waitFor(() => expect(status()).toBe('WAITING'))
    expect(screen.getByRole('button', { name: 'Stop' })).toBeTruthy()
    await act(async () => { f.query.setQueryData(calls, { data: { items: [{ ...waiting, step_id: 'old' }] } }) })
    await waitFor(() => expect(status()).toBe('RUNNING'))
    view.unmount()
    f.query.clear()
  })

  it('offers supported retries only and drops a previous run conflict after recovery', async () => {
    const f = fixture()
    const key = queryKeys.route('fixture', 'HIST-01', { agent_id: 'second' }, { limit: 10 })
    const failed = { run_id: 'failed', status: 'FAILED', error_code: 'MODEL_STREAM_FAILED', revision: 3 }
    const show = (run: object) => f.query.setQueryData(key, { data: { items: [run] } })
    show(failed)
    const view = render(f.draw('second'))
    await screen.findByText('MODEL_STREAM_FAILED')
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull()
    await act(async () => { show({ ...failed, retryable: true }) })
    fireEvent.click(await screen.findByRole('button', { name: 'Retry' }))
    await screen.findByText('Retry conflict')
    expect(f.request.mock.calls.find(([input]) => input.route.id === 'AG-04')?.[0].body)
      .toEqual({ failed_run_id: 'failed', expected_failed_run_revision: 3 })
    await act(async () => { show({ run_id: 'new', status: 'COMPLETED', error_code: null }) })
    await waitFor(() => expect(screen.queryByText('Retry conflict')).toBeNull())
    expect(screen.queryByText('MODEL_STREAM_FAILED')).toBeNull()
    view.unmount()
    f.query.clear()
  })

  it('waits for new reply bodies and rebuilds its baseline when Context replaces the previous tail', async () => {
    const unavailableMessages = new Set(['message-301'])
    const f = fixture([1, 2, 300, 301], unavailableMessages)
    const view = render(f.draw('first'))
    await screen.findByText('Message 300')
    const announcements = screen.getByRole('status', { name: 'New assistant replies' })
    await act(async () => {
      f.query.setQueryData(f.contextKey('first'), { pages: [{ data: page(301, 202, 'older') }, { data: page(201, 101, null) }], pageParams: [undefined, 'older'] })
    })
    await waitFor(() => expect(screen.getAllByRole('article').at(-1)?.getAttribute('aria-label')).toContain('Loading'))
    await waitFor(() => expect(f.query.isFetching()).toBe(0))
    expect(announcements.textContent).toBe('')
    unavailableMessages.clear()
    await act(async () => { await f.query.invalidateQueries({ predicate: query => query.queryKey.includes('CORE-06') }) })
    await waitFor(() => expect(announcements.textContent).toBe('New assistant reply. Message 301'))
    // A context edit removes the tail and brings previously unloaded history
    // into view. Neither these old IDs nor a later reorder are new replies.
    await act(async () => {
      f.query.setQueryData(f.contextKey('first'), { pages: [{ data: page(2, 1, null) }], pageParams: [undefined] })
    })
    await screen.findByText('Message 1')
    expect(announcements.textContent).toBe('')
    await act(async () => {
      f.query.setQueryData(f.contextKey('first'), { pages: [{ data: { items: [{ ...item(1), ordinal: 3 }, item(2)], next_cursor: null, collection_revision: '2' } }], pageParams: [undefined] })
    })
    expect(announcements.textContent).toBe('')
    view.unmount()
    f.query.clear()
  })

  it('announces new committed replies without replaying initial history, pagination or repeated refreshes', async () => {
    const f = fixture([1, 51, 101, 151, 201, 300, 301, 302])
    const view = render(f.draw('first'))
    await screen.findByText('Message 300')
    const announcements = screen.getByRole('status', { name: 'New assistant replies' })
    expect(announcements.textContent).toBe('')
    expect(screen.getByRole('region', { name: 'Conversation messages' }).hasAttribute('aria-live')).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: 'Earlier messages' }))
    await screen.findByText('Message 151')
    fireEvent.click(screen.getByRole('button', { name: 'Earlier messages' }))
    await screen.findByText('Message 101')
    fireEvent.click(screen.getByRole('button', { name: 'Load earlier messages' }))
    await screen.findByText('Message 51')
    expect(announcements.textContent).toBe('')
    // No active Run or streaming overlay exists. A reconnect/background query
    // update still announces replies while the reader remains in older history.
    const refreshed = { pages: [{ data: page(301, 202, 'older') }, { data: page(201, 102, 'oldest') }, { data: page(101, 1, null) }], pageParams: [undefined, 'older', 'oldest'] }
    await act(async () => { f.query.setQueryData(f.contextKey('first'), refreshed) })
    await waitFor(() => expect(announcements.textContent).toBe('New assistant reply. Message 301'))
    expect(screen.getAllByRole('article')[0]?.textContent).toContain('Message 51')
    const announcementNode = announcements.firstChild
    fireEvent.click(screen.getByRole('button', { name: 'Latest messages' }))
    await screen.findByText('Message 301')
    await act(async () => {
      f.query.setQueryData(f.contextKey('first'), structuredClone(refreshed))
      await f.query.invalidateQueries({ predicate: query => query.queryKey.includes('CORE-06') })
    })
    expect(announcements.firstChild).toBe(announcementNode)
    await act(async () => {
      f.query.setQueryData(f.contextKey('first'), { ...refreshed, pages: [{ data: page(302, 203, 'older') }, ...refreshed.pages.slice(1)] })
    })
    await waitFor(() => expect(announcements.textContent).toBe('New assistant reply. Message 302'))
    view.rerender(f.draw('second'))
    await screen.findByText('Message 1')
    expect(announcements.textContent).toBe('')
    view.unmount()
    f.query.clear()
  })

  it('browses cached earlier messages before fetching, restores navigation focus and can show all', async () => {
    const f = fixture()
    const view = render(f.draw('first'))
    await screen.findByText('Message 300')
    expect(screen.getAllByRole('article')).toHaveLength(100)
    fireEvent.click(screen.getByRole('button', { name: 'Earlier messages' }))
    await screen.findByText('Message 151')
    expect(f.request.mock.calls.filter(([input]) => input.route.id === 'CTX-01')).toHaveLength(0)
    expect(document.activeElement).toBe(screen.getByRole('region', { name: 'Conversation messages' }))
    fireEvent.click(screen.getByRole('button', { name: 'Earlier messages' }))
    await screen.findByText('Message 101')
    fireEvent.click(screen.getByRole('button', { name: 'Load earlier messages' }))
    await screen.findByText('Message 51')
    expect(f.request.mock.calls.filter(([input]) => input.route.id === 'CTX-01')).toHaveLength(1)
    expect(screen.getAllByRole('article')).toHaveLength(100)
    fireEvent.click(screen.getByRole('button', { name: 'Show all loaded messages' }))
    await waitFor(() => expect(screen.getAllByRole('article')).toHaveLength(300))
    fireEvent.click(screen.getByRole('button', { name: 'Show recent messages' }))
    await waitFor(() => expect(screen.getAllByRole('article')).toHaveLength(100))
    view.rerender(f.draw('second'))
    await screen.findByText('Message 1')
    expect(screen.queryByText('Message 300')).toBeNull()
    view.unmount()
    f.query.clear()
  })

  it('keeps the selected older window when new messages arrive', async () => {
    const f = fixture()
    const view = render(f.draw('first'))
    await screen.findByText('Message 300')
    fireEvent.click(screen.getByRole('button', { name: 'Earlier messages' }))
    await screen.findByText('Message 151')
    await act(async () => {
      f.query.setQueryData(f.contextKey('first'), { pages: [{ data: page(301, 202, 'older') }, { data: page(201, 102, 'oldest') }], pageParams: [undefined, 'older'] })
    })
    await waitFor(() => expect(screen.getAllByRole('article')[0]?.textContent).toContain('Message 151'))
    expect(screen.queryByText('Message 301')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Latest messages' }))
    await screen.findByText('Message 301')
    view.unmount()
    f.query.clear()
  })
})
