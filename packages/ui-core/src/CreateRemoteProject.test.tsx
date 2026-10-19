// @vitest-environment happy-dom
import { MantineProvider } from '@mantine/core'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { LensApiError, type LensApiClient } from '@lens/api-client'
import { CreateRemoteProject, WorkspaceAccessError } from './CreateRemoteProject.js'

afterEach(cleanup)

it('explains how to authorize local folders instead of showing a generic server denial', () => {
  render(<MantineProvider><WorkspaceAccessError isLocal error={new LensApiError({ code: 'EXECUTOR_ACCESS_DENIED', httpStatus: 403, message: 'Denied' })} /></MantineProvider>)
  expect(screen.getByText('Folder access needs authorization')).not.toBeNull()
  expect(screen.getByText(/EXECUTOR_ALLOWED_PARENT_DIR/)).not.toBeNull()
  expect(screen.getByText(/Selecting a folder does not grant/)).not.toBeNull()
})

it('defaults to this computer, selects native folders, and requires manual paths for named remote Executors', async () => {
  const request = vi.fn(async (input: { route: { id: string }; body?: unknown }) => {
    if (input.route.id === 'EXEC-01') return { data: { items: [
      { executor_id: 'procurement', name: 'Procurement server', is_local: false, default_workspace_path: null },
      { executor_id: 'local', name: 'This computer', is_local: true, default_workspace_path: 'C:/Workspaces' }
    ] } }
    return { data: { cancelled: false, chosen_path: 'C:/Contracts' } }
  })
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={queryClient}><MantineProvider><CreateRemoteProject client={{ scopeKey: 'picker', request } as unknown as LensApiClient} projects={[]} onClose={vi.fn()} onCreated={vi.fn()} workspaceProjectId="project-one" /></MantineProvider></QueryClientProvider>)
  const picker = await screen.findByRole('button', { name: 'Choose folder…' })
  const executor = screen.getByLabelText('Executor') as HTMLSelectElement
  expect(executor.value).toBe('local')
  expect((screen.getByLabelText('Folder path') as HTMLInputElement).value).toBe('C:/Workspaces')
  fireEvent.click(picker)
  await waitFor(() => expect((screen.getByLabelText('Folder path') as HTMLInputElement).value).toBe('C:/Contracts'))
  expect(request).toHaveBeenCalledWith(expect.objectContaining({ route: expect.objectContaining({ id: 'PRJ-11' }), body: { executor_id: 'local' } }))
  fireEvent.change(executor, { target: { value: 'procurement' } })
  expect(screen.queryByRole('button', { name: 'Choose folder…' })).toBeNull()
  expect((screen.getByLabelText('Folder path') as HTMLInputElement).value).toBe('')
  fireEvent.change(screen.getByLabelText('Folder path'), { target: { value: '/srv/contracts' } })
  fireEvent.change(screen.getByLabelText('Workspace name'), { target: { value: 'Contracts' } })
  fireEvent.click(screen.getByRole('button', { name: 'Add Workspace' }))
  await waitFor(() => expect(request).toHaveBeenCalledWith(expect.objectContaining({ route: expect.objectContaining({ id: 'WSP-02' }), body: expect.objectContaining({ executor_id: 'procurement', paths: ['/srv/contracts'] }) })))
})
