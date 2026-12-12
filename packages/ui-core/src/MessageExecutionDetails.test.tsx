// @vitest-environment happy-dom
import { LensApiError, type LensApiClient, type RequestInput } from '@lens/api-client'
import type { MessageDocument } from '@lens/contracts-types'
import { navigation } from '@lens/domain'
import { MantineProvider } from '@mantine/core'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { MessageExecutionDetails, messageSourceStep } from './MessageExecutionDetails.js'
import { RecoveryGuidance } from './recovery-guidance.js'

const queries: QueryClient[] = []
const previousTab = navigation().tab
const previousSurface = navigation().surface
afterEach(() => { cleanup(); for (const query of queries.splice(0)) query.clear(); navigation().hydrate({ tab: previousTab, surface: previousSurface }) })

function draw(options: { readonly stepId?: string | null; readonly streaming?: boolean; readonly attempts?: () => unknown; readonly calls?: () => unknown } = {}) {
  const request = vi.fn(async (input: RequestInput) => {
    if (input.route.id === 'HIST-04') return { data: options.attempts?.() ?? { items: [], next_cursor: null } }
    if (input.route.id === 'HIST-06') return { data: options.calls?.() ?? { items: [], next_cursor: null } }
    if (input.route.id === 'CORE-04') return { data: { results: [{ call_id: 'call-1', outcome: 'success', content: { structured_content: { path: 'fixture.txt', changed: true } } }] } }
    throw new Error(`Unexpected route: ${input.route.id}`)
  })
  const query = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  queries.push(query)
  const client = { request, scopeKey: 'fixture-project' } as unknown as LensApiClient
  render(<MantineProvider><QueryClientProvider client={query}>
    <MessageExecutionDetails client={client} stepId={options.stepId === undefined ? 'step-fixture' : options.stepId} streaming={options.streaming === true} />
  </QueryClientProvider></MantineProvider>)
  return { request, query }
}

function openDetails() {
  const details = screen.getByText('Request details').closest('details')!
  details.open = true
  fireEvent(details, new Event('toggle', { bubbles: true }))
}

it('distinguishes a priority request from a standard or missing provider receipt', async () => {
  draw({ attempts: () => ({ items: [
    { id: 'one', kind: 'agent', preparation: { requested_service_tier: 'priority' }, observation: { service_tier: 'default' } },
    { id: 'two', kind: 'agent', preparation: { requested_service_tier: 'priority' } }
  ] }) })
  openDetails()
  await screen.findByText('Requested tier priority · Actual tier default')
  expect(screen.getByText('Requested tier priority · Actual tier not reported')).toBeTruthy()
})

it('uses a recorded source step and never guesses one from a current Agent model', () => {
  expect(messageSourceStep({ metadata: { source_step_id: 'step-fixture' } } as unknown as MessageDocument)).toBe('step-fixture')
  expect(messageSourceStep({ metadata: { source_step_id: 7, model: 'current/model' } } as unknown as MessageDocument)).toBeNull()
  expect(messageSourceStep({ metadata: null } as unknown as MessageDocument)).toBeNull()
  const fixture = draw({ stepId: null })
  openDetails()
  expect(screen.getByText(/Model, tools and context changes are unknown/)).not.toBeNull()
  expect(fixture.request).not.toHaveBeenCalled()
})

it('loads actual step attempts and Calls only on demand without exposing stored request bodies', async () => {
  const fixture = draw({
    attempts: () => ({ next_cursor: 'next-page', items: [
      { id: 'attempt-1', kind: 'agent', model: 'fixture/first', state: 'TERMINAL', outcome: 'failed', error_code: 'MODEL_NOT_FOUND',
        request: { messages: [{ content: 'private prompt fixture' }] }, preparation: { projection_decisions: [{ stage: 'snip', sourceTokens: 8000, projectedTokens: 5000 }] } },
      { id: 'attempt-2', kind: 'agent', model: 'fixture/fallback', state: 'TERMINAL', outcome: 'success', preparation: { projection_decisions: [] } },
      { id: 'attempt-3', kind: 'compaction', model: 'fixture/compactor', state: 'TERMINAL', outcome: 'success' }
    ] }),
    calls: () => ({ next_cursor: null, items: [
      { call_id: 'call-1', capability_id: 'edit_file', requested_capability: 'edit_file', state: 'TERMINAL', outcome: 'success', outcome_unknown: false, policy_value: 'ask', auto_review_passed: true, error_code: null },
      { call_id: 'call-2', capability_id: 'terminal_command_run', requested_capability: 'terminal_command_run', state: 'TERMINAL', outcome: 'failed', outcome_unknown: false, policy_value: 'read_only', auto_review_passed: null, error_code: 'PERMISSION_DENIED' }
    ] })
  })
  expect(fixture.request).not.toHaveBeenCalled()
  openDetails()
  expect(await screen.findByText('fixture/fallback')).not.toBeNull()
  expect(screen.getByText('fixture/first')).not.toBeNull()
  expect(screen.getByText(/snip: 8,000 → 5,000 estimated tokens/)).not.toBeNull()
  expect(screen.getByText(/Compaction attempt: success/)).not.toBeNull()
  expect(screen.getByText(/File operations in loaded Calls: 1/)).not.toBeNull()
  expect(await screen.findByText(/edit_file: fixture.txt · changed/)).not.toBeNull()
  expect(screen.getByText(/Review: passed/)).not.toBeNull()
  expect(screen.getByText(/Review the device permissions/)).not.toBeNull()
  expect(screen.getByText(/More attempts are available/)).not.toBeNull()
  expect(screen.queryByText('private prompt fixture')).toBeNull()
  expect(fixture.request.mock.calls.map(([input]) => input.route.id).sort()).toEqual(['CORE-04', 'HIST-04', 'HIST-06'])
  for (const [input] of fixture.request.mock.calls) expect(input.path).toEqual({ step_id: 'step-fixture' })
  fireEvent.click(screen.getByRole('button', { name: 'View session trace' }))
  expect(navigation().tab).toBe('trace')
})

it('shows unavailable data as unknown and reports failed reads', async () => {
  draw({ attempts: () => { throw new LensApiError({ code: 'PERMISSION_DENIED', message: 'Cannot read attempts.' }) } })
  openDetails()
  expect(await screen.findByText('Cannot read attempts.')).not.toBeNull()
  expect(screen.getByText('Context changes are unknown.')).not.toBeNull()
  expect(screen.queryByText(/No projection changes are recorded/)).toBeNull()
})

it('does not present an unconfirmed file outcome as a completed change', async () => {
  draw({ calls: () => ({ next_cursor: null, items: [{ call_id: 'call-1', capability_id: 'edit_file', requested_capability: 'edit_file',
    state: 'TERMINAL', outcome: 'failed', outcome_unknown: true, policy_value: null, auto_review_passed: null, error_code: null }] }) })
  openDetails()
  expect(await screen.findByText(/edit_file: fixture.txt · change status unknown/)).not.toBeNull()
  expect(screen.queryByText(/fixture.txt · changed/)).toBeNull()
})

it('keeps a running Call unknown when its result arrives before the Call refresh', async () => {
  draw({ calls: () => ({ next_cursor: null, items: [{ call_id: 'call-1', capability_id: 'edit_file', requested_capability: 'edit_file',
    state: 'RUNNING', outcome: null, outcome_unknown: false, policy_value: null, auto_review_passed: null, error_code: null }] }) })
  openDetails()
  expect(await screen.findByText(/edit_file: fixture.txt · change status unknown/)).not.toBeNull()
  expect(screen.queryByText(/fixture.txt · changed/)).toBeNull()
})

it('refreshes an open streaming view with the server attempt state', async () => {
  let outcome: string | null = null
  const fixture = draw({ streaming: true, attempts: () => ({ next_cursor: null, items: [
    { id: 'attempt-1', kind: 'agent', model: 'fixture/model', state: outcome === null ? 'RUNNING' : 'TERMINAL', outcome, preparation: { projection_decisions: [] } }
  ] }) })
  openDetails()
  const item = (await screen.findByText('fixture/model')).closest('li')!
  expect(within(item).getByText(/RUNNING/)).not.toBeNull()
  outcome = 'success'
  await fixture.query.invalidateQueries()
  await waitFor(() => expect(within(item).getByText(/success/)).not.toBeNull())
})

it('offers the relevant settings entry for model configuration errors', () => {
  render(<MantineProvider><RecoveryGuidance code="MODEL_CREDENTIAL_MISSING" /></MantineProvider>)
  fireEvent.click(screen.getByRole('button', { name: 'Model settings' }))
  expect(navigation().surface).toBe('settings-models')
})

it('explains a declined approval without suggesting an automatic retry', () => {
  render(<MantineProvider><RecoveryGuidance code="CALL_REJECTED" /></MantineProvider>)
  expect(screen.getByText(/approval was declined/)).not.toBeNull()
  expect(screen.queryByRole('button', { name: /retry/i })).toBeNull()
})
