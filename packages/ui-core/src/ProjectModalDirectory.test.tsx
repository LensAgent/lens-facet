// @vitest-environment happy-dom
import type { LensApiClient, RequestInput } from '@lens/api-client'
import { MantineProvider } from '@mantine/core'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { ProjectModal } from './ProjectModal.js'

vi.mock('./project-list.js', () => ({ useProjectWorkspaces: () => ({ data: { data: { items: [
  { workspace_id: 'workspace', name: 'Workspace', paths: ['/workspace'], revision: 1 }
] } } }) }))

const queries: QueryClient[] = []
afterEach(() => { cleanup(); for (const query of queries.splice(0)) query.clear() })

function draw(delayNext = false, snapshotPaging = true, agentId: string | null = 'active-agent') {
  const calls = new Map<string, { readonly path: string; readonly offset: number; readonly directory_nul_delimited?: boolean; readonly directory_digest?: string }>()
  let finishNext: (() => void) | undefined
  const blocked = new Promise<void>(resolve => { finishNext = resolve })
  const request = vi.fn(async (input: RequestInput) => {
    if (input.route.id === 'CORE-15') return { data: { directory_snapshot_paging_supported: snapshotPaging } }
    if (input.route.id === 'CALL-02') {
      const body = input.body as { readonly capability_id: string; readonly arguments: { readonly path: string; readonly offset: number; readonly directory_nul_delimited?: boolean; readonly directory_digest?: string } }
      expect(body.capability_id).toBe('read_file')
      expect(body).toMatchObject({ agent_id: 'active-agent' })
      const id = String(calls.size + 1)
      calls.set(id, body.arguments)
      return { data: { call_id: id } }
    }
    const id = String(input.path?.call_id ?? input.path?.result_id)
    if (input.route.id === 'CALL-03') return { data: { summary: { state: 'TERMINAL', outcome: 'success' }, result_id: id } }
    if (input.route.id !== 'RES-01') throw new Error(`Unexpected route: ${input.route.id}`)
    const call = calls.get(id)!
    if (delayNext && call.path === '/workspace' && call.offset === 9) await blocked
    const delimiter = snapshotPaging ? '\0' : '\n'
    const digest = snapshotPaging ? { directory_digest: 'a'.repeat(64) } : {}
    const structured = call.path === '/workspace/.agents'
      ? { kind: 'directory', content: `skills/${delimiter}`, offset: 0, next_offset: 8, size_bytes: 8, total_entries: 1, eof: true, ...digest }
      : call.offset === 0
        ? { kind: 'directory', content: `.agents/${delimiter}`, offset: 0, next_offset: 9, size_bytes: 19, total_entries: 2, eof: false, ...digest }
        : { kind: 'directory', content: `other.txt${delimiter}`, offset: 9, next_offset: 19, size_bytes: 19, total_entries: 2, eof: true, ...digest }
    return { data: { result_id: id, call_id: id, outcome: 'success', text: null, structured, artifact_ids: [], truncated: false } }
  })
  const query = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  queries.push(query)
  render(<MantineProvider><QueryClientProvider client={query}><ProjectModal agentId={agentId} client={{ request } as unknown as LensApiClient}
    projectId="project" projectName="Project" workspaceId="workspace" onClose={() => undefined}
    onWorkspaceSelected={() => undefined} /></QueryClientProvider></MantineProvider>)
  return { calls, finishNext: () => finishNext?.() }
}

it('keeps workspace controls accessible without making unowned Calls', async () => {
  const fixture = draw(false, true, null)
  expect(await screen.findByText(/select an Agent to browse files/)).not.toBeNull()
  expect(screen.getByRole('button', { name: 'Manage workspaces' })).not.toBeNull()
  expect(fixture.calls.size).toBe(0)
})

it('browses hidden directories and reads remaining entries on demand', async () => {
  const fixture = draw()
  expect(await screen.findByRole('button', { name: '.agents' })).not.toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Load more' }))
  expect(await screen.findByRole('button', { name: 'other.txt' })).not.toBeNull()
  expect([...fixture.calls.values()].map(call => call.offset)).toEqual([0, 9])
  expect([...fixture.calls.values()].map(call => call.directory_nul_delimited)).toEqual([true, true])
  expect([...fixture.calls.values()][1]?.directory_digest).toBe('a'.repeat(64))
  fireEvent.click(screen.getByRole('button', { name: '.agents' }))
  expect(await screen.findByRole('button', { name: 'skills' })).not.toBeNull()
})

it('uses the existing text contract with an older Core', async () => {
  const fixture = draw(false, false)
  expect(await screen.findByRole('button', { name: '.agents' })).not.toBeNull()
  expect(screen.getByText(/cannot verify all directory changes/)).not.toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Load more' }))
  expect(await screen.findByRole('button', { name: 'other.txt' })).not.toBeNull()
  expect([...fixture.calls.values()].every(call => call.directory_nul_delimited === undefined)).toBe(true)
})

it('does not add an older page to a newly selected directory', async () => {
  const fixture = draw(true)
  fireEvent.click(await screen.findByRole('button', { name: 'Load more' }))
  await waitFor(() => expect(fixture.calls.size).toBe(2))
  fireEvent.click(screen.getByRole('button', { name: '.agents' }))
  expect(await screen.findByRole('button', { name: 'skills' })).not.toBeNull()
  await act(async () => fixture.finishNext())
  expect(screen.queryByRole('button', { name: 'other.txt' })).toBeNull()
  expect(screen.getByRole('button', { name: 'skills' })).not.toBeNull()
})
