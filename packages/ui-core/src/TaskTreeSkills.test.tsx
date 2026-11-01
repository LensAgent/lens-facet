// @vitest-environment happy-dom
import type { LensApiClient, RequestInput } from '@lens/api-client'
import { connectionStore } from '@lens/domain'
import { MantineProvider } from '@mantine/core'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { TaskTree } from './TaskTree.js'

const previousPhase = connectionStore.getState().phase
afterEach(() => { cleanup(); connectionStore.setState({ phase: previousPhase }) })

it('opens Skill settings from a Project with no Tasks', async () => {
  connectionStore.setState({ phase: 'synced' })
  const request = vi.fn(async (input: RequestInput) => {
    if (input.route.id === 'PRJ-01') return { data: { items: [{ project_id: 'empty', name: 'Empty project', revision: 0, archived_at: null }] } }
    if (['PRJ-07', 'WSP-01', 'EXEC-01'].includes(input.route.id)) return { data: { items: [] } }
    if (input.route.id === 'PRJ-03') return { data: { project: { name: 'Empty project', revision: 0, max_subagent_depth: 4 } } }
    if (input.route.id === 'PRJ-12') return { data: { project_revision: 0, disabled_skill_ids: [], skills: [
      { capability_id: 'skill:example', name: 'Example Skill', description: 'Fixture' }
    ] } }
    throw new Error(`Unexpected route ${input.route.id}`)
  })
  const query = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  const client = { request, scopeKey: 'fixture' } as unknown as LensApiClient
  render(<MantineProvider><QueryClientProvider client={query}><TaskTree client={client} archiveMode="active" search=""
    selectedProjectId="empty" selectedTaskId={null} selectedSessionId={null} selectedWorkspaceId={null}
    onSelect={() => {}} onSelectProject={() => {}} onSelectWorkspace={() => {}} /></QueryClientProvider></MantineProvider>)
  fireEvent.click(await screen.findByRole('button', { name: 'More actions for Empty project' }))
  fireEvent.click(await screen.findByText('Project settings'))
  expect(await screen.findByRole('checkbox', { name: 'Example Skill' })).not.toBeNull()
  expect(request.mock.calls.find(([input]) => input.route.id === 'PRJ-12')?.[0].path).toEqual({ project_id: 'empty' })
  query.clear()
})
