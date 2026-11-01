// @vitest-environment happy-dom
import { MantineProvider } from '@mantine/core'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { LensApiClient, RequestInput } from '@lens/api-client'
import { afterEach, expect, it, vi } from 'vitest'
import { setPreferences, type LocalPreferences } from './local-preferences.js'
import { SettingsTools } from './SettingsTools.js'

vi.mock('./SettingsWeb.js', () => ({ SettingsWeb: () => null }))

const queries: QueryClient[] = []
afterEach(() => { cleanup(); for (const query of queries.splice(0)) query.clear(); window.localStorage.clear() })

function draw(mode: () => 'eager' | 'deferred') {
  const request = vi.fn(async (input: RequestInput) => {
    if (input.route.id !== 'CAP-01') throw new Error(`Unexpected route: ${input.route.id}`)
    return { data: { items: [{ capability_id: 'fixture.tool', name: 'Fixture tool', short_description: 'A tool',
      definition_version: '1', model_surfaces: ['native'], load_mode: mode() }], next_cursor: null } }
  })
  const query = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  queries.push(query)
  render(<MantineProvider><QueryClientProvider client={query}><SettingsTools client={{ request } as unknown as LensApiClient} /></QueryClientProvider></MantineProvider>)
  return { request, query }
}

it('shows the server mode in both views, ignoring an obsolete browser preference', async () => {
  setPreferences({ capabilityLoadModes: { 'fixture.tool': 'eager' } } as unknown as Partial<LocalPreferences>)
  const first = draw(() => 'deferred')
  expect(await screen.findByText('Load mode: deferred')).not.toBeNull()
  expect(screen.queryByRole('combobox', { name: /Load mode/ })).toBeNull()
  fireEvent.click(screen.getByRole('tab', { name: 'List' }))
  expect(screen.getByRole('cell', { name: 'deferred' })).not.toBeNull()
  expect(first.request.mock.calls.every(([input]) => input.route.id === 'CAP-01')).toBe(true)
  cleanup()
  draw(() => 'deferred')
  expect(await screen.findByText('Load mode: deferred')).not.toBeNull()
})

it('updates the displayed mode when Core reports a new value', async () => {
  let mode: 'eager' | 'deferred' = 'deferred'
  const fixture = draw(() => mode)
  expect(await screen.findByText('Load mode: deferred')).not.toBeNull()
  mode = 'eager'
  await fixture.query.invalidateQueries({ queryKey: ['lens-reference', 'capabilities', 'tool'] })
  await waitFor(() => expect(screen.getByText('Load mode: eager')).not.toBeNull())
})
