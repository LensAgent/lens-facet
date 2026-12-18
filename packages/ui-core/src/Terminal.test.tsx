// @vitest-environment happy-dom
import { MantineProvider } from '@mantine/core'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { LensApiClient } from '@lens/api-client'
import type { CallDetail } from '@lens/contracts-types'
import { afterEach, expect, it, vi } from 'vitest'
import { Terminal } from './Terminal.js'

const send = vi.hoisted(() => vi.fn())
vi.mock('./direct-call.js', () => ({ useDirectCall: () => ({ mutate: send, error: null }) }))
const display = vi.hoisted(() => vi.fn())
vi.mock('@xterm/xterm', () => ({
  Terminal: class {
    open() {}
    dispose() {}
    resize(cols: number, rows: number) { display(['resize', cols, rows]) }
    write(bytes: Uint8Array, done: () => void) { display(Array.from(bytes)); done() }
  }
}))
afterEach(() => { cleanup(); display.mockClear(); send.mockClear() })

const base = { terminal_id: 'resource', running: true, stdin_open: true, state: 'input', tty: true,
  font: 'GNU Unifont', font_size: 12, columns: 128, rows: 48, resizes: [], offset: 0, next_offset: 0, raw_base64: '' }
const detail = { summary: { call_id: 'launch', workspace_id: 'workspace' }, agent_id: 'agent' } as CallDetail
function show(request: ReturnType<typeof vi.fn>) {
  render(<MantineProvider><QueryClientProvider client={new QueryClient()}>
    <Terminal client={{ request } as unknown as LensApiClient} detail={detail} />
  </QueryClientProvider></MantineProvider>)
}

it('reads without acknowledging output and sends controls to the same Agent-owned terminal', async () => {
  const request = vi.fn()
    .mockResolvedValueOnce({ data: { ...base, raw_base64: btoa('Hi'), next_offset: 2 } })
    .mockResolvedValue({ data: { ...base, running: false, offset: 2, next_offset: 3, raw_base64: btoa('!'), exit_code: 0 } })
  show(request)
  const field = await screen.findByLabelText('Standard input')
  fireEvent.change(field, { target: { value: '你好' } })
  for (const name of ['Send line', 'Send without newline', 'ArrowUp', 'Send EOF', 'Interrupt', 'Stop process']) {
    fireEvent.click(screen.getByRole('button', { name }))
  }
  expect(send.mock.calls.map(([payload]) => payload.arguments)).toEqual([
    { terminal_id: 'resource', input: '你好\r' },
    { terminal_id: 'resource', paste: '你好' },
    { terminal_id: 'resource', keys: ['ArrowUp'] },
    { terminal_id: 'resource', action: 'eof' },
    { terminal_id: 'resource', action: 'interrupt' },
    { terminal_id: 'resource', action: 'kill' }
  ])
  expect(send.mock.calls[0]?.[0]).toMatchObject({ agentId: 'agent', workspaceId: 'workspace', capabilityId: 'terminal_interact' })
  await screen.findByText('Exit 0')
  expect(screen.getByLabelText('Raw output').textContent).toBe('Hi!')
  expect(request.mock.calls.map(([input]) => input.query)).toEqual([{ cursor: '0' }, { cursor: '2' }])
  expect(screen.queryByRole('button', { name: 'Stop process' })).toBeNull()
})

it('replays a split UTF-8 character and resizes at the byte boundary, draining pages after exit', async () => {
  const state = { ...base, running: false, exit_code: 0 }
  const request = vi.fn()
    .mockResolvedValueOnce({ data: { ...state, raw_base64: btoa('\xe4\xb8'), next_offset: 2, has_more: true } })
    .mockResolvedValueOnce({ data: { ...state, raw_base64: btoa('\xad!'), offset: 2, next_offset: 4,
      resizes: [{ offset: 3, columns: 160, rows: 40 }] } })
  show(request)
  await screen.findByText('中!')
  expect(display.mock.calls.map(([value]) => value)).toEqual([[228, 184], [173], ['resize', 160, 40], [33]])
  expect(request).toHaveBeenCalledTimes(2)
})

it('limits each send by estimated tokens, including the appended newline', async () => {
  show(vi.fn().mockResolvedValue({ data: base }))
  const button = await screen.findByRole('button', { name: 'Send line' })
  const input = screen.getByLabelText('Standard input')
  fireEvent.change(input, { target: { value: 'x'.repeat(5996) } })
  expect(button.hasAttribute('disabled')).toBe(false)
  fireEvent.change(input, { target: { value: '中'.repeat(1498) + '🚀' } })
  expect(button.hasAttribute('disabled')).toBe(true)
  expect(screen.getByText(/Estimated 1501 tokens/)).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Stop process' }).hasAttribute('disabled')).toBe(false)
})
