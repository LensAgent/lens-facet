// @vitest-environment happy-dom
import { MantineProvider } from '@mantine/core'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { LensApiClient } from '@lens/api-client'
import type * as Primitives from './OperationsPrimitives.js'
import { OperationsCalls } from './OperationsCalls.js'

const submit = vi.hoisted(() => vi.fn())
vi.mock('./direct-call.js', () => ({ useDirectCall: () => ({ mutate: submit, error: null }) }))
vi.mock('./capability-catalog.js', () => ({ useCapabilityCatalog: () => ({
  data: { data: { items: [{ capability_id: 'terminal_command_run', name: 'Run command' }] } }, error: null
}) }))
vi.mock('./OperationsPrimitives.js', async original => ({
  ...await original<typeof Primitives>(),
  useOperationQuery: (_client: unknown, route: string) => ({
    data: route === 'CORE-15' ? { data: { shell_discovery_supported: true } }
      : route === 'WSP-06' ? { data: { shells: [{ kind: 'custom', executable: '/custom shell/interpreter' }], truncated: false } } : undefined,
    error: null, isPending: false, isFetching: false
  })
}))
afterEach(cleanup)

it('submits the chosen custom executable and the complete script from the Shell form', () => {
  const workspace = { project_id: 'project', workspace_id: 'workspace', name: 'Workspace', is_default: true, paths: [], revision: 0, created_at: '', updated_at: '' }
  render(<MantineProvider><QueryClientProvider client={new QueryClient()}>
    <OperationsCalls agentId="active-agent" client={{ scopeKey: 'fixture' } as LensApiClient} workspaceId="workspace" workspaces={[workspace]} onWorkspaceSelected={() => {}} />
  </QueryClientProvider></MantineProvider>)
  fireEvent.change(screen.getByLabelText('Capability'), { target: { value: 'terminal_command_run' } })
  fireEvent.click(screen.getByText('Shell script'))
  fireEvent.change(screen.getByLabelText('Shell', { exact: true }), { target: { value: '/custom shell/interpreter' } })
  fireEvent.change(screen.getByLabelText('Script'), { target: { value: 'print("one two")' } })
  fireEvent.click(screen.getByRole('button', { name: 'Run direct Call' }))
  expect(submit).toHaveBeenCalledWith({ agentId: 'active-agent', capabilityId: 'terminal_command_run', workspaceId: 'workspace',
    arguments: { shell_executable_path: '/custom shell/interpreter', command: 'print("one two")' } }, expect.anything())
})
