// @vitest-environment happy-dom
import type { LensApiClient, RequestInput } from '@lens/api-client'
import { connectionStore, navigation, navigationStore, type SyncController } from '@lens/domain'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { App } from './App.js'
import { mountWorkspace, WorkspaceHost } from './WorkspaceLayout.js'

const initialNavigation = navigationStore.getState()
const initialPhase = connectionStore.getState().phase
let dispose: (() => void) | undefined
afterEach(() => {
  act(() => dispose?.())
  navigationStore.setState(initialNavigation)
  connectionStore.setState({ phase: initialPhase })
})

function mountApp() {
  const root = document.body.appendChild(document.createElement('div'))
  const request = vi.fn(async (input: RequestInput) => {
    if (input.route.id === 'PRJ-01') return { data: { items: [{ project_id: 'p', name: 'Project' }] } }
    if (input.route.id === 'WSP-01') return { data: { items: [
      { workspace_id: 'other', name: 'Other', paths: ['other'], is_default: false },
      { workspace_id: 'default', name: 'Default', paths: ['default'], is_default: true }
    ] } }
    if (input.route.id === 'TASK-03') return { data: { task: { task_id: 't', title: 'Task' } } }
    if (input.route.id === 'SES-01') return { data: { items: [
      { session_id: 's', title: 'Existing session', status: 'idle', active_run_count: 0 }
    ] } }
    if (input.route.id === 'SES-03') throw new Error('Session detail unavailable')
    return { data: { items: [] } }
  })
  const client = { identity: { clientId: 'device' }, scopeKey: 'scope', projectId: 'p', request } as unknown as LensApiClient
  const sync = { start() {}, stop() {}, reconnect() {} } as unknown as SyncController
  const queries = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  connectionStore.setState({ phase: 'synced' })
  const unmount = mountWorkspace(root, host => {
    const panel = render(<WorkspaceHost.Provider value={host}><QueryClientProvider client={queries}>
      <App client={client} sync={sync} />
    </QueryClientProvider></WorkspaceHost.Provider>, { container: host.content })
    return () => panel.unmount()
  })
  dispose = () => { unmount(); queries.clear(); root.remove() }
  return request
}

it('opens the existing Session selected on the Task page', async () => {
  navigation().openTask('p', 't')
  const request = mountApp()
  fireEvent.click(await screen.findByRole('button', { name: /Existing session/u }))
  await waitFor(() => expect(navigation().sessionId).toBe('s'))
  expect(request.mock.calls.some(([input]) => input.route.id === 'SES-01' && input.path?.task_id === 't')).toBe(true)
})

it('opens the Project default Workspace from a Task and skips the Session list for an open Session', async () => {
  navigation().openTask('p', 't', 's')
  const request = mountApp()
  await waitFor(() => expect(request.mock.calls.some(([input]) => input.route.id === 'SES-03')).toBe(true))
  expect(request.mock.calls.some(([input]) => input.route.id === 'SES-01')).toBe(false)
  act(() => {
    navigation().openTask('p', 't')
    navigation().selectWorkspace('p', 'other')
  })
  fireEvent.click(await screen.findByRole('button', { name: 'Project files' }))
  await waitFor(() => expect(navigation().projectModalOpen).toBe(true))
  expect(navigation().workspaceId).toBe('default')
})

it('opens General from the workbench and reveals a deep-linked advanced destination', async () => {
  navigation().go('new')
  mountApp()
  fireEvent.click(await screen.findByRole('button', { name: /control center/i }))
  const nav = await screen.findByRole('navigation', { name: /control center/i })
  const buttons = within(nav).getAllByRole('button')
  expect(buttons.map(button => button.textContent?.trim())).toEqual(['General', 'Models', 'MCP', 'Audit', 'Advanced'])
  expect(buttons[0]?.getAttribute('aria-current')).toBe('page')
  act(() => navigation().go('diagnostics-logs'))
  await waitFor(() => expect((screen.getByRole('combobox', { name: 'Advanced' }) as HTMLSelectElement).value).toBe('diagnostics-logs'))
})
