// @vitest-environment happy-dom
import type { LensApiClient, RequestInput } from '@lens/api-client'
import { connectionStore, queryKeys } from '@lens/domain'
import { MantineProvider } from '@mantine/core'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { OperationsContext } from './OperationsContext.js'

const previousPhase = connectionStore.getState().phase
const queries: QueryClient[] = []
afterEach(() => { cleanup(); for (const query of queries.splice(0)) query.clear(); connectionStore.setState({ phase: previousPhase }) })

function draw(supportsCas = true) {
  connectionStore.setState({ phase: 'synced' })
  let override = { id: 'override-one', agent_id: 'agent-one', target_kind: 'message', target_id: 'message-one', instructions: 'Saved instruction', revision: 2 }
  const target = { id: 'context-one', kind: 'message', source_id: 'message-one', content: 'Original message', role: 'user', ordinal: 1, visible: true, locked: false }
  const page = (items: readonly unknown[] = []) => ({ items, next_cursor: null, collection_revision: 1 })
  const request = vi.fn(async (input: RequestInput) => {
    switch (input.route.id) {
      case 'AG-01': return { data: { session: { context_revision: 7 } } }
      case 'CORE-15': return { data: { context_override_cas_supported: supportsCas } }
      case 'CTX-01': case 'CORE-16': case 'CORE-17': return { data: page() }
      case 'CTX-03': return { data: [target] }
      case 'CTX-04': return { data: page([override]) }
      case 'CTX-06': return { data: override }
      case 'CTX-05': return { data: { id: 'override-new' } }
      case 'CTX-07':
        override = { ...override, instructions: String((input.body as { instructions: string }).instructions), revision: 3 }
        return { data: override }
      default: throw new Error(`Unexpected route: ${input.route.id}`)
    }
  })
  const query = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  queries.push(query)
  const client = { scopeKey: 'fixture', request } as unknown as LensApiClient
  render(<MantineProvider><QueryClientProvider client={query}><OperationsContext client={client} defaultAgentId="agent-one" /></QueryClientProvider></MantineProvider>)
  return { request, query, override }
}

it.each([true, false])('creates a selected Context target using the supported contract (CAS=%s)', async supportsCas => {
  const fixture = draw(supportsCas)
  const kind = await screen.findByRole('combobox', { name: 'Override target kind' })
  fireEvent.change(kind, { target: { value: 'message' } })
  fireEvent.click(await screen.findByRole('option', { name: /message · #1 · user/ }))
  fireEvent.change(screen.getByRole('textbox', { name: 'Override instructions' }), { target: { value: 'New instruction' } })
  expect(screen.getByText(/New instruction\s+Original message/)).not.toBeNull()
  if (!supportsCas) expect(screen.getByText(/cannot check the Context revision/)).not.toBeNull()
  fireEvent.click(screen.getByRole('button', { name: /^Create$/ }))
  await waitFor(() => expect(fixture.request.mock.calls.some(([input]) => input.route.id === 'CTX-05')).toBe(true))
  const input = fixture.request.mock.calls.find(([entry]) => entry.route.id === 'CTX-05')![0]
  expect(input.body).toEqual({ agent_id: 'agent-one', target_kind: 'message', target_id: 'message-one', instructions: 'New instruction',
    ...(supportsCas ? { expected_context_revision: 7 } : {}) })
})

it('updates the existing override with its revision and preserves a stale draft', async () => {
  const fixture = draw()
  const input = await screen.findByRole('textbox', { name: 'Edit override instructions' }) as HTMLTextAreaElement
  expect(input.value).toBe('Saved instruction')
  fireEvent.change(input, { target: { value: 'Updated instruction' } })
  act(() => fixture.query.setQueryData(queryKeys.route('fixture', 'CTX-06', { context_override_id: 'override-one' }, {}),
    { data: { ...fixture.override, instructions: 'Other edit', revision: 3 } }))
  expect(await screen.findByText(/changed while you were editing/)).not.toBeNull()
  expect(input.value).toBe('Updated instruction')
  expect(screen.getByRole('button', { name: 'Save override' }).hasAttribute('disabled')).toBe(true)
  fireEvent.click(screen.getByRole('button', { name: 'Reload override' }))
  expect(input.value).toBe('Other edit')
  fireEvent.change(input, { target: { value: 'Final instruction' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save override' }))
  await waitFor(() => expect(fixture.request.mock.calls.some(([entry]) => entry.route.id === 'CTX-07')).toBe(true))
  const request = fixture.request.mock.calls.find(([entry]) => entry.route.id === 'CTX-07')![0]
  expect(request.path).toEqual({ context_override_id: 'override-one' })
  expect(request.body).toEqual({ instructions: 'Final instruction', expected_revision: 3 })
})
