// @vitest-environment happy-dom
import { MantineProvider } from '@mantine/core'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { LensApiClient } from '@lens/api-client'
import type { CallDetail } from '@lens/contracts-types'
import { afterEach, expect, it, vi } from 'vitest'
import { TerminalSession } from './TerminalSession.js'

const send = vi.hoisted(() => vi.fn())
vi.mock('./direct-call.js', () => ({ useDirectCall: () => ({ mutate: send, error: null }) }))
afterEach(cleanup)

it('reads incremental output and targets the same session for stdin, EOF and stop', async () => {
  const request = vi.fn()
    .mockResolvedValueOnce({ data: { session_id: 'resource', running: true, stdin_open: true, cursor: '2:0', stdout: 'Hi', stderr: '' } })
    .mockResolvedValue({ data: { session_id: 'resource', running: false, stdin_open: false, cursor: '3:4', stdout: '!', stderr: 'done', exit_code: 0 } })
  const detail = { summary: { call_id: 'launch', workspace_id: 'workspace' }, agent_id: 'agent' } as CallDetail
  render(<MantineProvider><QueryClientProvider client={new QueryClient()}>
    <TerminalSession client={{ request } as unknown as LensApiClient} detail={detail} />
  </QueryClientProvider></MantineProvider>)
  await screen.findByText('Hi')
  fireEvent.change(screen.getByLabelText('Standard input'), { target: { value: '你好' } })
  for (const name of ['Send line', 'Close stdin', 'Stop process']) fireEvent.click(screen.getByRole('button', { name }))
  expect(send.mock.calls.map(([payload]) => payload.arguments)).toEqual([
    { session_id: 'resource', cursor: '2:0', stdin: '你好\n' },
    { session_id: 'resource', cursor: '2:0', eof: true },
    { session_id: 'resource', cursor: '2:0', stop: true }
  ])
  expect(send.mock.calls[0]?.[0].agentId).toBe('agent')
  await screen.findByText('Exit 0')
  expect(screen.getByLabelText('stdout').textContent).toBe('Hi!')
  expect(screen.getByLabelText('stderr').textContent).toBe('done')
  expect(request.mock.calls[1]?.[0].query).toEqual({ cursor: '2:0' })
  expect(screen.queryByRole('button', { name: 'Stop process' })).toBeNull()
})

it('drains remaining pages after exit, keeps the display bounded and marks missing output', async () => {
  const state = { session_id: 'resource', running: false, stdin_open: false, exit_code: 0, stderr: '' }
  const request = vi.fn()
    .mockResolvedValueOnce({ data: { ...state, cursor: '12:0', stdout: 'disconnected', has_more: true } })
    .mockResolvedValueOnce({ data: { ...state, cursor: '262160:0', stdout: 'x'.repeat(256 * 1024), cursor_expired: true, has_more: true } })
    .mockResolvedValueOnce({ data: { ...state, cursor: '262164:0', stdout: 'done', has_more: false } })
  const detail = { summary: { call_id: 'launch', workspace_id: 'workspace' }, agent_id: 'agent' } as CallDetail
  render(<MantineProvider><QueryClientProvider client={new QueryClient()}>
    <TerminalSession client={{ request } as unknown as LensApiClient} detail={detail} />
  </QueryClientProvider></MantineProvider>)
  await screen.findByText('Only the most recent output is displayed.')
  expect(screen.getByText(/Earlier output has expired/)).toBeTruthy()
  const stdout = screen.getByLabelText('stdout').textContent
  expect(stdout).toHaveLength(256 * 1024)
  expect(stdout?.endsWith('done')).toBe(true)
  expect(request.mock.calls.map(([input]) => input.query)).toEqual([{}, { cursor: '12:0' }, { cursor: '262160:0' }])
})

it('limits each send by estimated tokens, including the appended newline', async () => {
  const request = vi.fn().mockResolvedValue({ data: { session_id: 'resource', running: true,
    stdin_open: true, cursor: '0:0', stdout: '', stderr: '' } })
  const detail = { summary: { call_id: 'launch', workspace_id: 'workspace' }, agent_id: 'agent' } as CallDetail
  render(<MantineProvider><QueryClientProvider client={new QueryClient()}>
    <TerminalSession client={{ request } as unknown as LensApiClient} detail={detail} />
  </QueryClientProvider></MantineProvider>)
  const button = await screen.findByRole('button', { name: 'Send line' })
  const input = screen.getByLabelText('Standard input')
  fireEvent.change(input, { target: { value: 'x'.repeat(5996) } })
  expect(button.hasAttribute('disabled')).toBe(false)
  fireEvent.change(input, { target: { value: '中'.repeat(1498) + '🚀' } })
  expect(button.hasAttribute('disabled')).toBe(true)
  expect(screen.getByText(/Estimated 1501 tokens/)).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Stop process' }).hasAttribute('disabled')).toBe(false)
})
