// @vitest-environment happy-dom
import { LensApiError, type LensApiClient, type RequestInput } from '@lens/api-client'
import type { CallSummary, WorkspaceSummary } from '@lens/contracts-types'
import { MantineProvider } from '@mantine/core'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { FileRevert } from './FileRevert.js'

const queries: QueryClient[] = []
afterEach(() => { cleanup(); for (const query of queries.splice(0)) query.clear() })
const call = (id: string, workspace: string) => ({ call_id: id, workspace_id: workspace, requested_capability: 'edit_file', capability_id: 'edit_file',
  state: 'TERMINAL', outcome: 'success', outcome_unknown: false } as CallSummary)
const calls = [call('call-one', 'workspace-one'), call('call-two', 'workspace-two')]
const workspaces = [{ workspace_id: 'workspace-one', name: 'Alpha' }, { workspace_id: 'workspace-two', name: 'Beta' }] as WorkspaceSummary[]

function setup(options: { readonly conflict?: string; readonly failPreview?: boolean; readonly denyExecute?: boolean; readonly lostResponse?: boolean; readonly status?: string;
  readonly filePreview?: 'unsupported' | 'binary' | 'truncated' | 'mismatch' | 'absent' | 'no-newline' } = {}) {
  const query = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  queries.push(query)
  let attempts = 0
  const request = vi.fn(async (input: RequestInput) => {
    if (input.route.id === 'CALL-08') {
      if (options.failPreview) throw new LensApiError({ code: 'PERMISSION_DENIED', message: 'Read permission revoked.' })
      const { call_ids: ids, preview_path: path } = input.body as { call_ids: string[]; preview_path?: string }
      const result = ids[0] === 'revert-created'
      const file = { path: options.filePreview === 'mismatch' ? 'other.txt' : path, current_hash: 'current-hash',
        target_hash: options.filePreview === 'absent' ? '' : 'target-hash', current_text: options.filePreview === 'binary' ? '' : 'current line\n',
        target_text: options.filePreview === 'binary' || options.filePreview === 'absent' ? '' : 'restored line\n',
        current_exists: true, target_exists: options.filePreview !== 'absent', binary: options.filePreview === 'binary', truncated: options.filePreview === 'truncated',
        ...(options.filePreview === 'no-newline' ? { current_text: 'current line', target_text: 'restored line' } : {}) }
      return { data: { revertable: !options.conflict, calls: ids.map(id => ({ call_id: id, found: true,
        status: result ? options.status ?? 'COMMITTED' : 'COMMITTED', paths: ['sample.txt'] })),
      conflicts: options.conflict && !result ? [{ call_id: ids[0], path: 'sample.txt', reason: options.conflict }] : [],
      files: [{ path: 'sample.txt', action: 'restored' }], ...(path === undefined || options.filePreview === 'unsupported' ? {} : { preview: file }) } }
    }
    if (input.route.id === 'CALL-02') {
      attempts += 1
      if (options.denyExecute) throw new LensApiError({ code: 'PERMISSION_DENIED', httpStatus: 403, message: 'Write permission revoked.' })
      if (options.lostResponse && attempts === 1) throw new LensApiError({ code: 'CLIENT_TIMEOUT', message: 'Response timed out.' })
      return { data: { ...calls[0], call_id: 'revert-created', state: 'QUEUED', outcome: null } }
    }
    if (input.route.id === 'CALL-03') return { data: { summary: { ...calls[0], call_id: 'revert-created',
      state: 'TERMINAL', outcome: options.status === 'UNKNOWN' ? 'failed' : 'success', outcome_unknown: options.status === 'UNKNOWN', error_code: null }, result_id: null } }
    throw new Error(`Unexpected route ${input.route.id}`)
  })
  const client = { request, scopeKey: 'fixture' } as unknown as LensApiClient
  render(<MantineProvider><QueryClientProvider client={query}><FileRevert client={client} calls={calls} workspaces={workspaces} /></QueryClientProvider></MantineProvider>)
  return { request }
}

function select(name: string) { fireEvent.click(screen.getByRole('checkbox', { name: new RegExp(name) })) }
function group(name: string) { return screen.getByRole('heading', { name: new RegExp(`^${name} ·`) }).closest('.file-revert__group') as HTMLElement }
async function preview(name: string) {
  fireEvent.click(within(group(name)).getByRole('button', { name: 'Preview' }))
  await within(group(name)).findByText('sample.txt · restored')
}
async function confirm(name: string) {
  fireEvent.click(within(group(name)).getByRole('button', { name: 'Revert files' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Confirm revert' }))
}

it('previews selected Calls separately for each Workspace', async () => {
  const f = setup()
  select('Alpha'); select('Beta')
  expect(screen.getByText(/Each Workspace is previewed and reverted separately/)).not.toBeNull()
  await preview('Alpha'); await preview('Beta')
  expect(f.request.mock.calls.filter(([input]) => input.route.id === 'CALL-08').map(([input]) => input.body)).toEqual([
    { call_ids: ['call-one'] }, { call_ids: ['call-two'] }
  ])
})

it('loads only the selected file and renders current-to-restored changes', async () => {
  const f = setup()
  select('Alpha'); await preview('Alpha')
  fireEvent.click(within(group('Alpha')).getByRole('button', { name: 'View changes: sample.txt' }))
  const diff = await screen.findByLabelText('File differences')
  expect(diff.querySelector('.file-revert__removed')?.textContent).toBe('current line\n')
  expect(diff.querySelector('.file-revert__added')?.textContent).toBe('restored line\n')
  expect(f.request.mock.calls.filter(([input]) => input.route.id === 'CALL-08').at(-1)?.[0].body)
    .toEqual({ call_ids: ['call-one'], preview_path: 'sample.txt' })
})

it('separates changed lines when a file has no trailing newline', async () => {
  setup({ filePreview: 'no-newline' })
  select('Alpha'); await preview('Alpha')
  fireEvent.click(within(group('Alpha')).getByRole('button', { name: 'View changes: sample.txt' }))
  expect((await screen.findByLabelText('File differences')).textContent).toBe('current line\nrestored line')
})

it.each([
  ['unsupported', 'File preview is unavailable on this Executor.'],
  ['binary', 'Binary content cannot be displayed.'],
  ['truncated', 'Text preview is truncated; the full file is not shown.'],
  ['absent', /Restored: absent/],
  ['mismatch', 'The file-content preview is invalid.']
] as const)('distinguishes %s file previews', async (filePreview, message) => {
  setup({ filePreview })
  select('Alpha'); await preview('Alpha')
  fireEvent.click(within(group('Alpha')).getByRole('button', { name: 'View changes: sample.txt' }))
  expect(await screen.findByText(message)).not.toBeNull()
})

it.each(['content_changed', 'missing_record', 'no_history', 'outside_workspace', 'path_changed'])('shows %s and does not allow a forced revert', async conflict => {
  const f = setup({ conflict })
  select('Alpha'); await preview('Alpha')
  expect(within(group('Alpha')).getByText(new RegExp(conflict))).not.toBeNull()
  expect((within(group('Alpha')).getByRole('button', { name: 'Revert files' }) as HTMLButtonElement).disabled).toBe(true)
  expect(f.request.mock.calls.some(([input]) => input.route.id === 'CALL-02')).toBe(false)
})

it('surfaces a revoked read permission without offering a revert', async () => {
  const f = setup({ failPreview: true })
  select('Alpha')
  fireEvent.click(within(group('Alpha')).getByRole('button', { name: 'Preview' }))
  expect(await screen.findByText('Read permission revoked.')).not.toBeNull()
  expect(screen.queryByRole('button', { name: 'Revert files' })).toBeNull()
  expect(f.request.mock.calls.some(([input]) => input.route.id === 'CALL-02')).toBe(false)
})

it('reports revoked write permission after preview without claiming a completed revert', async () => {
  setup({ denyExecute: true })
  select('Alpha'); await preview('Alpha'); await confirm('Alpha')
  expect(await screen.findByText('Write permission revoked.')).not.toBeNull()
  expect(screen.queryByText('Executor history: COMMITTED')).toBeNull()
})

it('waits for the Call and Executor history before reporting a committed revert', async () => {
  const f = setup()
  select('Alpha'); await preview('Alpha'); await confirm('Alpha')
  expect(await screen.findByText('Executor history: COMMITTED')).not.toBeNull()
  const sent = f.request.mock.calls.find(([input]) => input.route.id === 'CALL-02')?.[0]
  expect(sent?.body).toEqual({ capability_id: 'revert_call', workspace_id: 'workspace-one', arguments: { call_ids: ['call-one'], force: false } })
  expect(sent?.idempotencyKey).toBeTruthy()
})

it.each(['UNKNOWN', 'ABORTED'])('does not report %s history as fully restored', async status => {
  setup({ status })
  select('Alpha'); await preview('Alpha'); await confirm('Alpha')
  expect(await screen.findByText(`Executor history: ${status}`)).not.toBeNull()
  expect(screen.getByText(/Some files may have changed/)).not.toBeNull()
})

it('reuses the same request key after a lost creation response', async () => {
  const f = setup({ lostResponse: true })
  select('Alpha'); await preview('Alpha'); await confirm('Alpha')
  expect(await screen.findByText('Response timed out.')).not.toBeNull()
  await confirm('Alpha')
  await waitFor(() => expect(screen.getByText('Executor history: COMMITTED')).not.toBeNull())
  const keys = f.request.mock.calls.filter(([input]) => input.route.id === 'CALL-02').map(([input]) => input.idempotencyKey)
  expect(keys).toHaveLength(2)
  expect(keys[0]).toBe(keys[1])
})
