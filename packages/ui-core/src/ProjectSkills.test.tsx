// @vitest-environment happy-dom
import { LensApiError, type LensApiClient, type RequestInput } from '@lens/api-client'
import { MantineProvider } from '@mantine/core'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { ProjectSkills } from './ProjectSkills.js'

const queries: QueryClient[] = []
afterEach(() => { cleanup(); for (const query of queries.splice(0)) query.clear() })

function setup(options: { readonly conflict?: boolean; readonly malformed?: boolean; readonly unsupported?: boolean; readonly unshared?: boolean } = {}) {
  const query = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  queries.push(query)
  let data = { project_revision: 3, disabled_skill_ids: ['skill:missing', 'skill:disabled'], skills: [
    { capability_id: 'skill:alpha', name: 'Alpha', description: 'Alpha description' },
    { capability_id: 'skill:disabled', name: 'Disabled', description: 'Available but disabled' }
  ] }
  const request = vi.fn(async (input: RequestInput) => {
    if (input.route.id === 'PRJ-12') {
      if (options.unshared) return { data: { project_revision: 1, skills: [], disabled_skill_ids: [], discovery_available: false, unshared_executors: ['remote'] } }
      if (options.unsupported) throw new LensApiError({ code: 'ROUTE_NOT_FOUND', message: 'The requested Route does not exist.' })
      return { data: options.malformed ? { skills: [] } : data }
    }
    if (input.route.id !== 'PRJ-13') throw new Error('Unexpected route')
    const body = input.body as { disabled_skill_ids: string[]; expected_project_revision: number }
    if (options.conflict || body.expected_project_revision !== data.project_revision) {
      data = { ...data, project_revision: 4 }
      throw new LensApiError({ code: 'REVISION_CONFLICT', message: 'Project changed.' })
    }
    expect(body.expected_project_revision).toBe(3)
    data = { ...data, project_revision: 4, disabled_skill_ids: body.disabled_skill_ids }
    return { data }
  })
  const client = { request, scopeKey: 'fixture' } as unknown as LensApiClient
  render(<MantineProvider><QueryClientProvider client={query}><ProjectSkills client={client} projectId="project-one" /></QueryClientProvider></MantineProvider>)
  return { request, query, advance: () => { data = { ...data, project_revision: 4 } } }
}

it('explains unverified workspaces without reporting an empty scan', async () => {
  setup({ unshared: true })
  await screen.findByText(/Skipped workspaces on remote/)
  expect(screen.queryByText('No Skills found.')).toBeNull()
})

it('saves discovered and missing Skill changes against the Project revision', async () => {
  const f = setup()
  const alpha = await screen.findByRole('checkbox', { name: 'Alpha' }) as HTMLInputElement
  const missing = screen.getByRole('checkbox', { name: 'skill:missing' }) as HTMLInputElement
  expect(alpha.checked).toBe(true)
  expect(missing.checked).toBe(false)
  expect(screen.getByText(/Unavailable in current Workspaces/)).not.toBeNull()
  fireEvent.click(alpha)
  fireEvent.click(missing)
  fireEvent.click(screen.getByRole('button', { name: 'Save Skills' }))
  await waitFor(() => expect((screen.getByRole('button', { name: 'Save Skills' }) as HTMLButtonElement).disabled).toBe(true))
  expect(f.request.mock.calls.find(([input]) => input.route.id === 'PRJ-13')?.[0].body).toEqual({
    disabled_skill_ids: ['skill:alpha', 'skill:disabled'], expected_project_revision: 3
  })
  expect(screen.queryByRole('checkbox', { name: 'skill:missing' })).toBeNull()
})

it('keeps conflicting edits until an explicit reload', async () => {
  setup({ conflict: true })
  fireEvent.click(await screen.findByRole('checkbox', { name: 'Alpha' }))
  fireEvent.click(screen.getByRole('button', { name: 'Save Skills' }))
  expect(await screen.findByText('Project changed.')).not.toBeNull()
  expect((screen.getByRole('checkbox', { name: 'Alpha' }) as HTMLInputElement).checked).toBe(false)
  expect((screen.getByRole('button', { name: 'Save Skills' }) as HTMLButtonElement).disabled).toBe(true)
  fireEvent.click(screen.getByRole('button', { name: 'Reload and discard changes' }))
  await waitFor(() => expect((screen.getByRole('checkbox', { name: 'Alpha' }) as HTMLInputElement).checked).toBe(true))
})

it('does not replace the draft revision when a background refresh observes another update', async () => {
  const f = setup()
  fireEvent.click(await screen.findByRole('checkbox', { name: 'Alpha' }))
  f.advance()
  await act(async () => { await f.query.refetchQueries() })
  fireEvent.click(screen.getByRole('button', { name: 'Save Skills' }))
  expect(await screen.findByText('Project changed.')).not.toBeNull()
  const sent = f.request.mock.calls.find(([input]) => input.route.id === 'PRJ-13')?.[0].body as { expected_project_revision: number }
  expect(sent.expected_project_revision).toBe(3)
})

it('does not treat an incomplete server response as an empty Skill list', async () => {
  setup({ malformed: true })
  expect(await screen.findByText('Project Skill settings are incomplete.')).not.toBeNull()
  expect(screen.queryByText('No Skills found.')).toBeNull()
})

it('explains when the connected Core lacks Project Skill settings', async () => {
  setup({ unsupported: true })
  expect(await screen.findByText(/connected Core does not support Project Skill settings/)).not.toBeNull()
  expect(screen.queryByRole('button', { name: 'Save Skills' })).toBeNull()
})
