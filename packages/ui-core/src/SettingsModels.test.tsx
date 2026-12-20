// @vitest-environment happy-dom
import { LensApiError, type LensApiClient, type RequestInput } from '@lens/api-client'
import type { ConfigDocument } from '@lens/contracts-types'
import { MantineProvider } from '@mantine/core'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { parse } from 'jsonc-parser'
import { afterEach, expect, it, vi } from 'vitest'
import { SettingsModels } from './SettingsModels.js'
import { setPreferences } from './local-preferences.js'

const queries: QueryClient[] = []
afterEach(() => { cleanup(); for (const query of queries.splice(0)) query.clear(); setPreferences({ language: 'en' }) })

const initialContent = `{
  // Preserve the provider catalog comment.
  "providers": {
    "fixture": {
      "adapter": "@ai-sdk/openai-compatible",
      "reasoningEfforts": ["none"],
      "options": {
        // Preserve the endpoint comment.
        "baseURL": "https://example.test/gateway/v1",
        "apiKey": "[redacted]",
        "maxRetries": 0
      },
      "models": {
        "fixture-model": {
          // Preserve the model budget comment.
          "contextWindowTokens": 128000,
          "maxOutputTokens": 8192,
          "programmaticToolCallingSupported": false,
          "futureBudget": {"mode": "retain"}
        }
      }
    }
  },
  "unrelated": 42
}`

const runtimeOptions = { models: [{ model_reference: 'fixture/fixture-model', context_window_tokens: 64000, allowed_reasoning_efforts: ['none'], automatic_compaction_threshold_tokens: 48000, compaction_threshold_source: 'provider' }], model_profiles: [] }
const communityCatalog = {
  provider_id: 'fixture', source: 'models.dev', source_provider_id: 'fixture-source',
  models: [{ model_id: 'fixture-model', context_window_tokens: 256000, source_updated_at: null }],
  fetched_at: '2026-10-31T00:00:00.000Z', content_digest: 'a'.repeat(64), revision: '1', configuration_changed: false
}

function draw({ content = initialContent, pendingRestart = [] as string[], readOptions = async (): Promise<unknown> => runtimeOptions, writeError = undefined as LensApiError | undefined, community = false } = {}) {
  let currentContent = content
  const document = (): ConfigDocument => ({ content: currentContent, content_omitted: false, file_digest: 'revision-one', active_config_digest: 'active-one', file_size_bytes: String(currentContent.length), file_valid: true, validation_errors: [], applied_hot: ['providers'], pending_restart: pendingRestart })
  const request = vi.fn(async (input: RequestInput) => {
    if (input.route.id === 'CORE-15') return { data: await readOptions() }
    if (input.route.id === 'CAT-03' && community) return { data: communityCatalog }
    if (input.route.id === 'CFG-03') {
      if (writeError !== undefined) throw writeError
      currentContent = (input.body as { content: string }).content
    } else if (input.route.id !== 'CFG-01') throw new Error(`Unexpected route: ${input.route.id}`)
    return { data: document() }
  })
  const query = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  queries.push(query)
  const client = { request } as unknown as LensApiClient
  render(<MantineProvider><QueryClientProvider client={query}><SettingsModels client={client} /></QueryClientProvider></MantineProvider>)
  const writes = () => request.mock.calls.filter(([input]) => input.route.id === 'CFG-03')
  const saved = () => writes()[0]![0].body as { content: string; expected_file_digest: string }
  return { request, writes, saved }
}

it.each([false, true])('offers Google only when the connected Core advertises the adapter (supported=%s)', async supported => {
  const fixture = draw({ readOptions: async () => ({ ...runtimeOptions, google_model_adapter_supported: supported }) })
  await screen.findByRole('spinbutton', { name: 'Context length' })
  await waitFor(() => expect(fixture.request.mock.calls.some(([input]) => input.route.id === 'CORE-15')).toBe(true))
  fireEvent.click(screen.getByRole('button', { name: 'Add provider' }))
  const editor = document.querySelector('.settings-provider--new') as HTMLElement
  const adapter = within(editor).getByRole('combobox', { name: 'Adapter' })
  await waitFor(() => expect(within(adapter).queryByRole('option', { name: '@ai-sdk/google' }) !== null).toBe(supported))
  if (supported) {
    fireEvent.change(adapter, { target: { value: '@ai-sdk/google' } })
    expect(within(editor).getByText(/Google adapter levels/)).not.toBeNull()
  }
})

it('distinguishes an unresolved environment reference from a stored credential and keeps optional on save', async () => {
  const fixture = draw({ content: initialContent.replace('"[redacted]"', '{"env":"FIXTURE_VARIABLE","optional":true}'),
    readOptions: async () => ({ ...runtimeOptions, models: [{ ...runtimeOptions.models[0], credential_status: 'missing' }] }) })
  await screen.findByText(/configured variable is unavailable.*Core restart/)
  expect((screen.getByRole('combobox', { name: 'Credential source' }) as HTMLSelectElement).value).toBe('env')
  expect(screen.getByDisplayValue('FIXTURE_VARIABLE')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Save provider' }))
  await waitFor(() => expect(fixture.writes()).toHaveLength(1))
  expect(parse(fixture.saved().content).providers.fixture.options.apiKey).toEqual({ env: 'FIXTURE_VARIABLE', optional: true })
  expect(screen.queryByText(/Changes are active/)).toBeNull()
})

it('opts a single OpenAI model into priority processing only when explicitly selected', async () => {
  const fixture = draw({ content: initialContent.replace('@ai-sdk/openai-compatible', '@ai-sdk/openai'),
    readOptions: async () => ({ ...runtimeOptions, openai_service_tier_supported: true }) })
  const input = await screen.findByRole('combobox', { name: 'Service tier · fixture/fixture-model' })
  expect((input as HTMLSelectElement).value).toBe('')
  fireEvent.change(input, { target: { value: 'priority' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save model' }))
  await waitFor(() => expect(fixture.writes()).toHaveLength(1))
  expect(parse(fixture.saved().content).providers.fixture.models['fixture-model'].serviceTier).toBe('priority')
})

it('uses a singular model count in the provider list and editor', async () => {
  draw()
  await waitFor(() => expect(screen.getAllByText('1 model')).toHaveLength(2))
  expect(screen.queryByText('1 models')).toBeNull()
})

it('does not offer native search for a Google model', async () => {
  draw({ content: initialContent.replace('@ai-sdk/openai-compatible', '@ai-sdk/google'),
    readOptions: async () => ({ ...runtimeOptions, google_model_adapter_supported: true }) })
  const select = await screen.findByRole('combobox', { name: 'Native web search for fixture/fixture-model' })
  expect(within(select).getByRole('option', { name: 'Supported by this endpoint and model' }).hasAttribute('disabled')).toBe(true)
})

it.each(['', ' ', '0', '-1', '1.5', String(Number.MAX_SAFE_INTEGER + 1)])('rejects invalid context length %j before writing config', async value => {
  const fixture = draw()
  const input = await screen.findByRole('spinbutton', { name: 'Context length' })
  fireEvent.change(input, { target: { value } })
  fireEvent.click(screen.getByRole('button', { name: 'Save model' }))
  await waitFor(() => expect(input.getAttribute('aria-invalid')).toBe('true'))
  const error = document.getElementById(input.getAttribute('aria-describedby')!)
  expect(error?.textContent).toMatch(/Context length (is required|must be a positive safe integer)/)
  expect(fixture.writes()).toHaveLength(0)
})

it('requires a positive output limit and writes it when adding a model', async () => {
  const fixture = draw()
  fireEvent.click(await screen.findByRole('button', { name: 'Add model' }))
  const editor = within(document.querySelector('.settings-model-editor.settings-provider--new') as HTMLElement)
  fireEvent.change(editor.getByPlaceholderText('gpt-4o'), { target: { value: 'new-model' } })
  fireEvent.change(editor.getByRole('spinbutton', { name: 'Context length' }), { target: { value: '128000' } })
  const output = editor.getByRole('spinbutton', { name: 'Maximum output tokens' })
  const save = editor.getByRole('button', { name: 'Save model' })
  fireEvent.click(save)
  await editor.findByText('CLIENT_INPUT_INVALID')
  expect(output.getAttribute('aria-invalid')).toBe('true')
  expect(fixture.writes()).toHaveLength(0)
  fireEvent.change(output, { target: { value: '16384' } })
  fireEvent.click(save)
  await waitFor(() => expect(fixture.writes()).toHaveLength(1))
  expect(parse(fixture.saved().content).providers.fixture.models['new-model'].maxOutputTokens).toBe(16384)
})

it('requires context length when repairing a model with the field missing', async () => {
  const fixture = draw({ content: initialContent.replace('"contextWindowTokens": 128000,', '') })
  const input = await screen.findByRole('spinbutton', { name: 'Context length' })
  fireEvent.blur(input)
  expect(screen.getByText('Context length is required.')).not.toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Save model' }))
  await screen.findByText('CLIENT_INPUT_INVALID')
  expect(fixture.writes()).toHaveLength(0)
})

it.each([1, 400000, Number.MAX_SAFE_INTEGER])('saves positive safe-integer context length %s with the source digest', async value => {
  const fixture = draw()
  fireEvent.change(await screen.findByRole('spinbutton', { name: 'Context length' }), { target: { value: String(value) } })
  fireEvent.click(screen.getByRole('button', { name: 'Save model' }))
  await waitFor(() => expect(fixture.writes()).toHaveLength(1))
  expect(fixture.saved().expected_file_digest).toBe('revision-one')
  expect(parse(fixture.saved().content).providers.fixture.models['fixture-model'].contextWindowTokens).toBe(value)
})

it.each([false, true])('requires confirmation and retains manual precedence after selecting catalog metadata (manual=%s)', async manual => {
  const fixture = draw({ community: true, readOptions: async () => ({ ...runtimeOptions, community_model_catalog_supported: true }) })
  const input = await screen.findByRole('spinbutton', { name: 'Context length' }) as HTMLInputElement
  const useValue = await screen.findByRole('button', { name: 'Use catalog value' })
  expect(input.value).toBe('128000')
  expect(fixture.writes()).toHaveLength(0)
  fireEvent.click(useValue)
  expect(input.value).toBe('256000')
  expect(fixture.writes()).toHaveLength(0)
  if (manual) fireEvent.change(input, { target: { value: '192000' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save model' }))
  await waitFor(() => expect(fixture.writes()).toHaveLength(1))
  expect(fixture.saved().expected_file_digest).toBe('revision-one')
  const savedModel = parse(fixture.saved().content).providers.fixture.models['fixture-model']
  expect(savedModel.contextWindowTokens).toBe(manual ? 192000 : 256000)
  expect(savedModel.catalogMetadata).toEqual(manual ? undefined : {
    source: 'models.dev', sourceProviderId: 'fixture-source', modelId: 'fixture-model',
    fetchedAt: communityCatalog.fetched_at, contentDigest: communityCatalog.content_digest,
    sourceUpdatedAt: null, contextWindowTokens: 256000
  })
})

it('updates community catalog controls when language changes without losing a model draft', async () => {
  const fixture = draw({ community: true, readOptions: async () => ({ ...runtimeOptions, community_model_catalog_supported: true }) })
  const input = await screen.findByRole('spinbutton', { name: 'Context length' }) as HTMLInputElement
  await screen.findByRole('button', { name: 'Use catalog value' })
  fireEvent.change(input, { target: { value: '192000' } })
  act(() => setPreferences({ language: 'zh-CN' }))
  expect(screen.getByRole('button', { name: '采用目录数值' })).not.toBeNull()
  expect(screen.getByRole('textbox', { name: '目录供应商 ID' })).not.toBeNull()
  expect(screen.getByText(/社区建议：192000/)).not.toBeNull()
  expect(input.value).toBe('192000')
  expect(fixture.writes()).toHaveLength(0)
})

it('preserves JSONC comments, legacy PTC and unknown fields when editing a model', async () => {
  const fixture = draw()
  const input = await screen.findByRole('spinbutton', { name: 'Context length' })
  expect(screen.queryByRole('combobox', { name: 'Programmatic tool calling' })).toBeNull()
  expect(screen.getByText(/does not control local programmatic tool calling/)).not.toBeNull()
  fireEvent.change(input, { target: { value: '256000' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save model' }))
  await waitFor(() => expect(fixture.writes()).toHaveLength(1))
  const expected = parse(initialContent)
  expected.providers.fixture.models['fixture-model'].contextWindowTokens = 256000
  expect(parse(fixture.saved().content)).toEqual(expected)
  expect(fixture.saved().content).toContain('// Preserve the model budget comment.')
  expect(fixture.saved().content).toContain('// Preserve the endpoint comment.')
})

it('preserves legacy compaction settings while saving supported model changes', async () => {
  const content = initialContent.replace('"unrelated": 42', '"compaction": { "summaryMaxTokens": 1000, "preservedSegmentTokens": 6000, "preservedSegmentBytes": 10000 },\n  "unrelated": 42')
  const fixture = draw({ content })
  fireEvent.change(await screen.findByRole('spinbutton', { name: 'Context length' }), { target: { value: '256000' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save model' }))
  await waitFor(() => expect(fixture.writes()).toHaveLength(1))
  expect(parse(fixture.saved().content).compaction).toEqual({ summaryMaxTokens: 1000, preservedSegmentTokens: 6000, preservedSegmentBytes: 10000 })
})

it.each(['https://example.test/gateway/v1', 'https://example.test/custom-api'])('keeps the exact Base URL path %s while preserving model data', async baseUrl => {
  const fixture = draw()
  fireEvent.change(await screen.findByRole('textbox', { name: 'Base URL' }), { target: { value: baseUrl } })
  fireEvent.change(screen.getByRole('textbox', { name: /Provider reasoning efforts/ }), { target: { value: 'none, high' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save provider' }))
  await waitFor(() => expect(fixture.writes()).toHaveLength(1))
  const expected = parse(initialContent)
  expected.providers.fixture.options.baseURL = baseUrl
  expected.providers.fixture.reasoningEfforts = ['none', 'high']
  expect(parse(fixture.saved().content)).toEqual(expected)
  expect(fixture.saved().content).toContain('// Preserve the model budget comment.')
  expect(fixture.saved().content).toContain('// Preserve the endpoint comment.')
  expect(fixture.request.mock.calls.every(([input]) => ['CFG-01', 'CFG-03', 'CORE-15'].includes(input.route.id))).toBe(true)
})

it('shows active values and inheritance separately from file values and pending restart', async () => {
  draw({ pendingRestart: ['server'] })
  const input = await screen.findByRole('spinbutton', { name: 'Context length' }) as HTMLInputElement
  expect(input.value).toBe('128000')
  expect(await screen.findByText(`${(64000).toLocaleString()} tokens`)).not.toBeNull()
  expect(screen.getByText(/File source: inherited provider reasoningEfforts/)).not.toBeNull()
  expect(screen.getByText(/Source: provider/)).not.toBeNull()
  const status = screen.getByRole('status', { name: 'Configuration application status' })
  expect(within(status).getByText('Restart required')).not.toBeNull()
  expect(within(status).getByText(/pending changes: server/)).not.toBeNull()
  expect(within(status).getByText(/Applied without restart: providers/)).not.toBeNull()
})

it('does not discard file edits when runtime facts arrive later', async () => {
  let finish: (value: unknown) => void = () => undefined
  const response = new Promise(resolve => { finish = resolve })
  draw({ readOptions: () => response })
  const input = await screen.findByRole('spinbutton', { name: 'Context length' }) as HTMLInputElement
  fireEvent.change(input, { target: { value: '256000' } })
  await act(async () => { finish(runtimeOptions) })
  await screen.findByText(`${(64000).toLocaleString()} tokens`)
  expect(input.value).toBe('256000')
})

it('keeps a config conflict visible and requires refresh before resubmitting', async () => {
  const fixture = draw({ writeError: new LensApiError({ code: 'CONFIG_CONFLICT', message: 'The configuration file changed.', httpStatus: 409 }) })
  fireEvent.click(await screen.findByRole('button', { name: 'Save model' }))
  expect(await screen.findByText('CONFIG_CONFLICT')).not.toBeNull()
  expect(screen.getByText('Refresh the source object, review the new revision, and confirm before resubmitting.')).not.toBeNull()
  expect(fixture.writes()).toHaveLength(1)
  expect(fixture.saved().expected_file_digest).toBe('revision-one')
  expect(screen.getByRole('button', { name: 'Refresh' })).not.toBeNull()
})

it.each(['ADAPTER_INCOMPATIBLE', 'MODEL_CREDENTIAL_MISSING', 'MODEL_NOT_FOUND'])('preserves distinct Core error %s when runtime options fail', async code => {
  draw({ readOptions: async () => { throw new LensApiError({ code, message: `Reported ${code}.` }) } })
  expect(await screen.findByText(code)).not.toBeNull()
  expect(screen.getByText(`Reported ${code}.`)).not.toBeNull()
  expect(screen.getByRole('spinbutton', { name: 'Context length' })).not.toBeNull()
})
