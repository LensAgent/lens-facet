// @vitest-environment happy-dom
import { LensApiError, type LensApiClient, type RequestInput } from '@lens/api-client'
import { connectionStore } from '@lens/domain'
import { MantineProvider } from '@mantine/core'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { AgentsPanel } from './AgentsPanel.js'

const queries: QueryClient[] = []
const previousPhase = connectionStore.getState().phase
afterEach(() => { cleanup(); for (const query of queries.splice(0)) query.clear(); connectionStore.setState({ phase: previousPhase }) })

function draw(failLoaded: boolean) {
  let loaded = false
  const request = vi.fn(async (input: RequestInput) => {
    if (input.route.id === 'SES-08') return { data: { items: [{ agent_id: 'agent-fixture', name: 'Fixture Agent',
      parent_agent_id: null, is_subagent: false, subagent_list: [], model_reference: 'fixture/model',
      model_reasoning_effort: 'none', policy_preset: 'default', revision: 3 }], next_cursor: null } }
    if (input.route.id === 'AG-05') {
      if (input.query?.view === 'assigned') return { data: { items: [{ capability_id: 'fixture.tool', load_mode: 'deferred' }], next_cursor: null } }
      if (failLoaded) throw new LensApiError({ message: 'Loaded capabilities unavailable.' })
      return { data: { items: loaded ? [{ capability_id: 'fixture.tool' }] : [], next_cursor: null } }
    }
    if (input.route.id === 'AG-07') { loaded = true; return { data: {} } }
    throw new Error(`Unexpected route: ${input.route.id}`)
  })
  const query = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  queries.push(query)
  connectionStore.setState({ phase: 'synced' })
  const client = { request, scopeKey: 'fixture' } as unknown as LensApiClient
  render(<MantineProvider><QueryClientProvider client={query}><AgentsPanel client={client} sessionId="session-fixture" /></QueryClientProvider></MantineProvider>)
  return request
}

it('keeps loading controls disabled when the server load state cannot be read', async () => {
  const request = draw(true)
  fireEvent.click(await screen.findByRole('button', { name: /Fixture Agent/ }))
  expect(await screen.findByText('Loaded capabilities unavailable.')).not.toBeNull()
  const button = screen.getByRole('button', { name: 'Load status unavailable' }) as HTMLButtonElement
  expect(button.disabled).toBe(true)
  expect(request.mock.calls.every(([input]) => input.route.id !== 'AG-07' && input.route.id !== 'AG-08')).toBe(true)
})

it('uses the existing per-Agent load command after reading actual state', async () => {
  const request = draw(false)
  fireEvent.click(await screen.findByRole('button', { name: /Fixture Agent/ }))
  fireEvent.click(await screen.findByRole('button', { name: 'Not loaded · Load' }))
  await waitFor(() => expect(screen.getByRole('button', { name: 'Loaded · Unload' })).not.toBeNull())
  const write = request.mock.calls.find(([input]) => input.route.id === 'AG-07')?.[0]
  expect(write?.body).toEqual({ capability_ids: ['fixture.tool'], expected_agent_revision: 3 })
})
