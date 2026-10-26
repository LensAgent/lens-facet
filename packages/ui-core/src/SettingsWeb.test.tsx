// @vitest-environment happy-dom
import { MantineProvider } from '@mantine/core'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { LensApiClient, RequestInput } from '@lens/api-client'
import type { WebSearchOptions } from '@lens/contracts-types'
import { parse } from 'jsonc-parser'
import { afterEach, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { SettingsWeb, WebSearchFacts } from './SettingsWeb.js'
import { WebActivityView } from './WebActivity.js'

afterEach(cleanup)

it('saves the four-mode choice and fetch setting through Core without replacing backend options', async () => {
  let content = '{\n// keep this comment\n"web":{"search":{"mode":"standalone","standalone":{"backend":"exa","type":"deep"}}},"unrelated":42\n}'
  const request = vi.fn(async (input: RequestInput) => {
    if (input.route.id === 'CFG-03') content = (input.body as { content: string }).content
    const data = input.route.id === 'CORE-15' ? { models: [] } : { content, file_digest: 'revision-one', content_omitted: false }
    return { data }
  })
  const client = { request } as unknown as LensApiClient
  const query = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  render(<MantineProvider><QueryClientProvider client={query}><SettingsWeb client={client} /></QueryClientProvider></MantineProvider>)
  const select = await screen.findByRole('combobox', { name: 'Search mode' })
  expect(Array.from((select as HTMLSelectElement).options).map(option => option.value)).toEqual(['none', 'native', 'standalone', 'both'])
  fireEvent.change(select, { target: { value: 'both' } })
  fireEvent.click(screen.getByRole('checkbox', { name: 'Enable independent page fetch' }))
  fireEvent.click(screen.getByRole('button', { name: 'Save web settings' }))
  await waitFor(() => expect(request.mock.calls.some(([input]) => input.route.id === 'CFG-03')).toBe(true))
  const saved = request.mock.calls.find(([input]) => input.route.id === 'CFG-03')![0].body as { content: string; expected_file_digest: string }
  expect(saved.expected_file_digest).toBe('revision-one')
  expect(saved.content).toContain('// keep this comment')
  expect(parse(saved.content)).toEqual({ web: { search: { mode: 'both', standalone: { backend: 'exa', type: 'deep' } }, fetch: { enabled: false } }, unrelated: 42 })
})

it('shows configured both separately from the only available standalone path', () => {
  const value: WebSearchOptions = { mode: 'both', native_supported: false, native_enabled: false, standalone_enabled: true,
    standalone_backend: 'exa', fetch_enabled: true, unavailable_reason: 'native_search_not_supported' }
  const html = renderToStaticMarkup(<WebSearchFacts value={value} />)
  expect(html).toContain('<strong>both</strong>')
  expect(html).toContain('<strong>standalone</strong>')
  expect(html).toContain('Configuration is not fully satisfied')
  expect(renderToStaticMarkup(<WebSearchFacts value={undefined} />)).toContain('has not been provided by Core')
})

it('renders source links and native outcomes without making unsafe URLs clickable', () => {
  const html = renderToStaticMarkup(<WebActivityView activity={{ searches: [{ call_id: 's', mode: 'native', query: 'fixture', status: 'failed' }], sources: [
    { source_id: 'good', url: 'https://example.com/docs', title: 'Fixture docs' },
    { source_id: 'bad', url: 'javascript:alert(1)', title: 'Unsafe' }
  ] }} />)
  expect(html).toContain('Native web search · failed')
  expect(html).toContain('href="https://example.com/docs"')
  expect(html).toContain('noopener noreferrer')
  expect(html).not.toContain('javascript:')
})
