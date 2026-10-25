// @vitest-environment happy-dom
import { MantineProvider } from '@mantine/core'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { LensApiClient, RequestInput } from '@lens/api-client'
import { connectionStore, queryKeys } from '@lens/domain'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ChatView } from './ChatView.js'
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

function fixture() {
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
      case 'HIST-01': case 'CALL-01': case 'TASK-01': data = { items: [], next_cursor: null, collection_revision: '1' }; break
      case 'CTX-01': data = page(100, 1, null); break
      case 'CORE-06': data = { items: (input.body as { message_ids: string[] }).message_ids.map(messageId => ({
        message_id: messageId, role: 'user', body_text: `Message ${messageId.slice('message-'.length)}`
      })), missing_ids: [] }; break
      default: throw new Error(`Unexpected route ${input.route.id}`)
    }
    return { data, correlationId: null, status: 200, durationMs: 0, headers: {} }
  })
  const client = { scopeKey: 'fixture', request } as unknown as LensApiClient
  const draw = (agentId: string) => <MantineProvider><QueryClientProvider client={query}>
    <ChatView client={client} agentId={agentId} agents={[]} onSwitchAgent={() => undefined} onSwitchSession={() => undefined} />
  </QueryClientProvider></MantineProvider>
  return { query, request, contextKey, draw }
}

describe('ChatView window navigation', () => {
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
