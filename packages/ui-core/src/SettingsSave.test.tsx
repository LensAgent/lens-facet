// @vitest-environment happy-dom
import { LensApiError, type LensApiClient, type RequestInput } from '@lens/api-client'
import { MantineProvider } from '@mantine/core'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { parse } from 'jsonc-parser'
import { afterEach, expect, it } from 'vitest'
import { SettingsAgents } from './SettingsAgents.js'
import { SettingsPolicy } from './SettingsPolicy.js'

afterEach(cleanup)

function draw(Editor: typeof SettingsAgents, content: string, conflict = false) {
  const writes: { content: string; expected_file_digest: string }[] = []
  const request = async (input: RequestInput) => {
    if (input.route.id === 'CORE-15') return { data: { user_prompts_supported: true } }
    if (input.route.id === 'CAP-01') return { data: { items: [{ kind: 'tool', name: 'Read', capability_id: 'read_file' }] } }
    if (input.route.id === 'CFG-03') {
      const body = input.body as typeof writes[number]
      writes.push(body)
      if (conflict) throw new LensApiError({ message: 'Configuration changed.', code: 'CONFIG_CONFLICT', httpStatus: 409 })
      content = body.content
    } else if (input.route.id !== 'CFG-01') throw new Error(`Unexpected route ${input.route.id}`)
    return { data: { content, file_digest: writes.length ? 'second' : 'first', file_valid: true } }
  }
  const client = { request } as unknown as LensApiClient
  const query = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })
  render(<MantineProvider><QueryClientProvider client={query}><Editor client={client} /></QueryClientProvider></MantineProvider>)
  return writes
}

it('writes the compactor role once with an explicit empty policy and keeps unrelated settings', async () => {
  const writes = draw(SettingsAgents, '{"roles":{"compactor":{"model":"example/model","future":true}}}')
  fireEvent.click(await screen.findByRole('button', { name: 'Save role' }))
  await waitFor(() => expect(writes).toHaveLength(1))
  expect(writes[0]!.expected_file_digest).toBe('first')
  expect(parse(writes[0]!.content).roles.compactor).toMatchObject({
    model: 'example/model', policyPreset: null, contextStrategy: 'default', capabilities: [], future: true
  })
})

it('updates terminal defaults without replacing other worker settings', async () => {
  const writes = draw(SettingsAgents, '{"worker":{"parallelism":3,"terminal":{"columns":160}}}')
  const section = within(await screen.findByRole('form', { name: 'Terminal defaults' }))
  fireEvent.change(section.getByRole('textbox', { name: 'Terminal font' }), { target: { value: 'My Mono' } })
  fireEvent.click(section.getByRole('button', { name: 'Save terminal defaults' }))
  await waitFor(() => expect(writes).toHaveLength(1))
  expect(writes[0]!.expected_file_digest).toBe('first')
  expect(parse(writes[0]!.content).worker).toEqual({
    parallelism: 3, terminal: { columns: 160, rows: 48, font: 'My Mono', fontSize: 12, scale: 1 }
  })
})

it('clears only the selected policy instead of storing a null override', async () => {
  const writes = draw(SettingsPolicy, '{"policyPresets":{"Read":{"capabilities":{"read_file":"read_only","other":"ask"}}}}')
  fireEvent.click(await screen.findByRole('button', { name: 'Clear policy for read_file' }))
  await waitFor(() => expect(writes).toHaveLength(1))
  expect(parse(writes[0]!.content).policyPresets.Read.capabilities).toEqual({ other: 'ask' })
})

it('keeps the prompt draft when a conflicting save refreshes the source revision', async () => {
  const writes = draw(SettingsAgents, '{"userPrompts":{"system":{"version":2,"content":"Original"}}}', true)
  const field = await screen.findByRole('textbox', { name: 'Additional system instructions' }) as HTMLTextAreaElement
  const form = within(field.closest('article')!)
  fireEvent.change(field, { target: { value: 'My draft' } })
  fireEvent.click(form.getByRole('button', { name: 'Save' }))
  const reload = await form.findByRole('button', { name: 'Reload' })
  expect(writes).toHaveLength(1)
  expect(writes[0]!.expected_file_digest).toBe('first')
  expect(parse(writes[0]!.content).userPrompts.system).toEqual({ version: 3, content: 'My draft' })
  expect(field.value).toBe('My draft')
  expect((form.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true)
  fireEvent.click(reload)
  expect(field.value).toBe('Original')
})
