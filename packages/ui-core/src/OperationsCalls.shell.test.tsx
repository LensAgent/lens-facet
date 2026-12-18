// @vitest-environment happy-dom
import { MantineProvider } from '@mantine/core'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { LensApiClient } from '@lens/api-client'
import type * as Primitives from './OperationsPrimitives.js'
import { OperationsCalls } from './OperationsCalls.js'

vi.mock('./capability-catalog.js', () => ({ useCapabilityCatalog: () => ({
  data: { data: { items: [{ capability_id: 'terminal_command_run', name: 'Run command' }] } }, error: null
}) }))
vi.mock('./OperationsPrimitives.js', async original => ({
  ...await original<typeof Primitives>(),
  useOperationQuery: (_client: unknown, route: string) => ({
    data: route === 'WSP-06' ? { data: { shells: [{ kind: 'custom', executable: '/custom shell/interpreter' }], truncated: false } } : undefined,
    error: null, isPending: false, isFetching: false
  })
}))
afterEach(cleanup)

it('only submits a complete script through a selected Shell and follows its Call without polling for completion', async () => {
  const request = vi.fn().mockResolvedValue({ data: { call_id: 'launch-1' } })
  const workspace = { project_id: 'project', workspace_id: 'workspace', name: 'Workspace', is_default: true, paths: [], revision: 0, created_at: '', updated_at: '' }
  render(<MantineProvider><QueryClientProvider client={new QueryClient()}>
    <OperationsCalls agentId="active-agent" client={{ scopeKey: 'fixture', request } as unknown as LensApiClient} workspaceId="workspace" workspaces={[workspace]} onWorkspaceSelected={() => {}} />
  </QueryClientProvider></MantineProvider>)
  fireEvent.change(screen.getByLabelText('Capability'), { target: { value: 'terminal_command_run' } })
  expect(screen.queryByLabelText('Arguments')).toBeNull()
  expect(screen.queryByText('Direct arguments')).toBeNull()
  expect(screen.getByRole('button', { name: 'Run Shell script' }).hasAttribute('disabled')).toBe(true)
  fireEvent.change(screen.getByLabelText('Shell', { exact: true }), { target: { value: '/custom shell/interpreter' } })
  fireEvent.change(screen.getByLabelText('Script'), { target: { value: 'print("one two")' } })
  fireEvent.click(screen.getByLabelText('Use a TTY for interactive programs'))
  fireEvent.click(screen.getByRole('button', { name: 'Run Shell script' }))
  await screen.findByText('launch-1')
  expect(request).toHaveBeenCalledTimes(1)
  expect(request.mock.calls[0]?.[0].body).toEqual({ agent_id: 'active-agent', capability_id: 'terminal_command_run', workspace_id: 'workspace',
    arguments: { shell_executable_path: '/custom shell/interpreter', command: 'print("one two")', tty: true } })
})
