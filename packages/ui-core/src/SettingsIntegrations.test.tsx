// @vitest-environment happy-dom
import type { LensApiClient, RequestInput } from '@lens/api-client'
import { MantineProvider } from '@mantine/core'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { parse } from 'jsonc-parser'
import { afterEach, expect, it } from 'vitest'
import { SettingsIntegrations } from './SettingsIntegrations.js'

afterEach(cleanup)

function draw(pending = false) {
  let content = `{
    "mcpServers": { "math": { "endpoint": "http://localhost/mcp" } },
    "roles": {
      "agent": { "capabilities": ["read_file"] },
      // Keep the other role unchanged.
      "subagent": { "capabilities": [] }
    }
  }`
  const saved: string[] = []
  const client = { request: async (input: RequestInput) => {
    if (input.route.id === 'CORE-15') return { data: { capabilities: ['mcp:math/double', 'mcp:other/read'] } }
    if (input.route.id === 'CFG-03') {
      content = (input.body as { content: string }).content
      saved.push(content)
    }
    return { data: { content, file_digest: 'fixture', pending_restart: pending ? ['mcpServers'] : [],
      mcp_discovery: { math: { state: 'succeeded', tool_count: 1 } } } }
  } } as unknown as LensApiClient
  const query = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<MantineProvider><QueryClientProvider client={query}><SettingsIntegrations client={client} /></QueryClientProvider></MantineProvider>)
  return saved
}

it('keeps discovered MCP tools opt-in and scopes each change to the chosen role', async () => {
  const saved = draw()
  const option = await screen.findByRole('checkbox', { name: 'agent · mcp:math/double' })
  expect(screen.getByText('Found 1 tool.')).toBeTruthy()
  expect(screen.queryByText('mcp:other/read')).toBeNull()
  expect(saved).toHaveLength(0)
  fireEvent.click(option)
  await waitFor(() => expect((option as HTMLInputElement).checked).toBe(true))
  expect(parse(saved[0]!).roles).toEqual({ agent: { capabilities: ['read_file', 'mcp:math/double'] }, subagent: { capabilities: [] } })
  expect(saved[0]).toContain('// Keep the other role unchanged.')
  await waitFor(() => expect(option.hasAttribute('disabled')).toBe(false))
  fireEvent.click(option)
  await waitFor(() => expect(saved).toHaveLength(2))
  expect(parse(saved[1]!).roles.agent.capabilities).toEqual(['read_file'])
})

it('does not offer assignments or refresh against a previous MCP configuration', async () => {
  draw(true)
  await screen.findByText(/pending a Core restart/)
  expect(screen.queryByRole('checkbox')).toBeNull()
  expect(screen.queryByText('Refresh discovery')).toBeNull()
})
