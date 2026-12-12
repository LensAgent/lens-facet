// @vitest-environment happy-dom
import { MantineProvider } from '@mantine/core'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { LensApiClient, RequestInput } from '@lens/api-client'
import type { CallSummary } from '@lens/contracts-types'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CallTimelineItem } from './ChatView.js'

/**
 * The waiting-Call controls, asserted against a rendered DOM. These were written from the Server's answer
 * shapes and could not be verified here at all before Testing Library was available -- the branch a
 * reader actually meets is chosen by `wait_reason`, and the previous code chose the unreachable one.
 */
const base: CallSummary = {
  call_id: 'call_1',
  source: 'llm',
  workspace_id: 'workspace_1',
  step_id: 'step_1',
  attempt_id: 'attempt_1',
  partition_id: null,
  partition_ordinal: null,
  partition_kind: null,
  call_ordinal: 0,
  requested_capability: 'ask_user',
  capability_id: 'ask_user',
  policy_value: 'ask',
  effect_scope: 'read_only',
  parent_call_id: null,
  state: 'WAITING',
  wait_reason: 'user_input',
  legacy_state: 'WAITING_USER',
  auto_review_passed: null,
  user_prompt: null,
  outcome: null,
  outcome_unknown: false,
  yielded_at: null,
  error_code: null,
  revision: 2,
  created_at: '2026-09-13T00:00:00.000Z',
  updated_at: '2026-09-13T00:00:00.000Z'
} as CallSummary

function draw(call: CallSummary, onAction = vi.fn(), respond: (input: RequestInput) => unknown = () => ({ summary: call, arguments: {} })) {
  const query = new QueryClient()
  const request = vi.fn(async (input: RequestInput) => ({ data: respond(input) }))
  const client = { request, scopeKey: 'fixture' } as unknown as LensApiClient
  render(
    <MantineProvider><QueryClientProvider client={query}>
      <CallTimelineItem client={client} actionPending={false} call={call} onAction={onAction} />
    </QueryClientProvider></MantineProvider>
  )
  return { onAction, request }
}

afterEach(cleanup)

describe('CallTimelineItem', () => {
  it.each([['program', 'Programmatic call'], ['user', 'User call'], ['llm', 'Agent call']] as const)('identifies %s calls and their parent', (source, label) => {
    draw({ ...base, source, state: 'TERMINAL', wait_reason: null, outcome: 'success',
      parent_call_id: source === 'program' ? 'parent-call-12345' : null })
    expect(screen.getByText(`${label} · success`)).toBeTruthy()
    expect(screen.queryByTitle('parent-call-12345') !== null).toBe(source === 'program')
  })

  it('asks the prompt\u2019s own question, not a generic one', () => {
    draw({ ...base, user_prompt: { kind: 'policy_approval', question: 'Approve the Capability call ask_user?' } } as CallSummary)
    expect(screen.getByText('Approve the Capability call ask_user?')).not.toBeNull()
  })

  it('shows the command, each argument, and the effective workspace before approval', async () => {
    const call = { ...base, project_id: 'project_1', source: 'program', parent_call_id: 'parent',
      capability_id: 'terminal_command_run', requested_capability: 'terminal_command_run', user_prompt: { kind: 'policy_approval' } } as CallSummary
    const { request } = draw(call, vi.fn(), input => input.route.id === 'CALL-03'
      ? { summary: call, arguments: { command: 'node', args: ['settle.mjs', 'input files'] } }
      : { workspace_id: 'workspace_1', name: 'Orders', paths: ['fixture-root'] })
    const button = screen.getByRole('button', { name: 'Approve' }) as HTMLButtonElement
    expect(button.disabled).toBe(true)
    await waitFor(() => expect(button.disabled).toBe(false))
    expect(request.mock.calls.map(([input]) => [input.route.id, input.path])).toEqual([
      ['CALL-03', { call_id: 'call_1' }], ['WSP-03', { project_id: 'project_1', workspace_id: 'workspace_1' }]
    ])
    expect(screen.getByText(/Working directory · Workspace root · Orders/).textContent).toContain('fixture-root')
    expect(screen.getAllByText('fixture-root')).toHaveLength(1)
    expect(JSON.parse(screen.getByLabelText('Arguments').textContent!)).toEqual({ command: 'node', args: ['settle.mjs', 'input files'] })
  })

  it('distinguishes an explicit working directory from the workspace root', async () => {
    const call = { ...base, project_id: 'project_1', capability_id: 'terminal_command_run', user_prompt: { kind: 'policy_approval' } } as CallSummary
    draw(call, vi.fn(), input => input.route.id === 'CALL-03'
      ? { summary: call, arguments: { command: 'node', cwd: 'reports' } }
      : { workspace_id: 'workspace_1', name: 'Orders', paths: ['fixture-root'] })
    await screen.findByLabelText('Arguments')
    expect(screen.getByText('Working directory').textContent).toContain('reports')
    expect(screen.getByText('Workspace root · Orders').textContent).toContain('fixture-root')
  })

  it.each(['stale', 'failure'])('blocks blind approval but preserves rejection when details are %s', async reason => {
    const call = { ...base, user_prompt: { kind: 'policy_approval' } }
    const { onAction } = draw(call, vi.fn(), () => {
      if (reason === 'failure') throw new Error('unavailable')
      return { summary: { ...call, revision: 1 }, arguments: { stale: true } }
    })
    await screen.findByRole('alert')
    expect((screen.getByRole('button', { name: 'Approve' }) as HTMLButtonElement).disabled).toBe(true)
    expect(screen.queryByLabelText('Arguments')).toBeNull()
    screen.getByRole('button', { name: 'Reject' }).click()
    expect(onAction).toHaveBeenCalledWith('CALL-07', { expected_revision: 2, answer: 'reject' })
  })

  it('shows nested MCP arguments before accepting the prompt decision', async () => {
    // Every `ask`-policy Capability lands here: the Server records `policy_approval` with
    // `wait_reason: user_input`, so this is the branch that had asked for hand-written JSON.
    const call = {
      ...base, source: 'program', capability_id: 'mcp:accounting/check_sum', requested_capability: 'mcp:accounting/check_sum',
      user_prompt: {
        kind: 'policy_approval',
        question: 'Approve?',
        options: [{ label: 'Approve', value: 'approve' }, { label: 'Reject', value: 'reject' }],
        allow_freeform: false
      }
    } as CallSummary
    const { onAction } = draw(call, vi.fn(), () => ({ summary: call, arguments: { amounts: [7, 11] } }))
    expect(JSON.parse((await screen.findByLabelText('Arguments')).textContent!)).toEqual({ amounts: [7, 11] })
    screen.getByRole('button', { name: 'Approve' }).click()
    expect(onAction).toHaveBeenCalledWith('CALL-07', { expected_revision: 2, answer: 'approve' })
    screen.getByRole('button', { name: 'Reject' }).click()
    expect(onAction).toHaveBeenLastCalledWith('CALL-07', { expected_revision: 2, answer: 'reject' })
  })

  it('hides the JSON box when the options are the whole answer', () => {
    draw({
      ...base,
      user_prompt: { kind: 'policy_approval', question: 'Approve?', options: [{ label: 'Approve', value: 'approve' }], allow_freeform: false }
    } as CallSummary)
    expect(screen.queryByLabelText('Structured answer')).toBeNull()
  })

  it('keeps the JSON box for a prompt with no options', () => {
    draw({ ...base, user_prompt: { kind: 'mcp_input_required' } } as CallSummary)
    expect(screen.getByLabelText('Structured answer')).not.toBeNull()
  })

  it('offers both when the prompt allows freeform alongside its options', () => {
    draw({
      ...base,
      user_prompt: { kind: 'question', question: 'Which?', options: [{ label: 'A', value: 'a' }], allow_freeform: true }
    } as CallSummary)
    expect(screen.getByRole('button', { name: 'A' })).not.toBeNull()
    expect(screen.getByLabelText('Structured answer')).not.toBeNull()
  })

  it('approves and rejects through the review Routes when the wait is a policy review', async () => {
    const { onAction } = draw({ ...base, wait_reason: 'policy_review', legacy_state: 'WAITING_REVIEW' } as CallSummary)
    await screen.findByLabelText('Arguments')
    screen.getByRole('button', { name: 'Approve' }).click()
    expect(onAction).toHaveBeenCalledWith('CALL-04', { expected_revision: 2 })
    screen.getByRole('button', { name: 'Reject' }).click()
    expect(onAction).toHaveBeenLastCalledWith('CALL-05', { expected_revision: 2 })
  })

  it('offers to cancel a Call that is running rather than waiting', () => {
    const { onAction } = draw({ ...base, state: 'RUNNING', wait_reason: null, legacy_state: 'EXECUTING' } as CallSummary)
    screen.getByRole('button', { name: 'Cancel call' }).click()
    expect(onAction).toHaveBeenCalledWith('CALL-06', { expected_revision: 2 })
  })

  it('reports a terminal failure and an unknown side effect', () => {
    draw({
      ...base,
      state: 'TERMINAL',
      wait_reason: null,
      outcome: 'failed',
      outcome_unknown: true,
      error_code: 'CAPABILITY_FAILED',
      legacy_state: 'COMPLETED'
    } as CallSummary)
    expect(screen.getByText('CAPABILITY_FAILED')).not.toBeNull()
    expect(screen.getByText(/final side effect outcome is unknown/u)).not.toBeNull()
    expect(screen.queryByRole('button', { name: 'Cancel call' })).toBeNull()
  })
})
