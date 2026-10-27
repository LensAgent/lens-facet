// @vitest-environment happy-dom
import { LensApiError, type LensApiClient } from '@lens/api-client'
import { MantineProvider } from '@mantine/core'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ManagedConfigEditor, StrongTrustOnly } from './ManagedConfigEditor.js'

const queries: QueryClient[] = []
afterEach(() => { cleanup(); for (const query of queries.splice(0)) query.clear() })

function draw(editor: boolean, request: () => Promise<unknown>) {
  const query = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  queries.push(query)
  const client = { request: vi.fn(request) } as unknown as LensApiClient
  return render(<MantineProvider><QueryClientProvider client={query}>
    {editor ? <ManagedConfigEditor client={client} /> : <StrongTrustOnly client={client}><p>Configuration available</p></StrongTrustOnly>}
  </QueryClientProvider></MantineProvider>)
}

describe.each([false, true])('configuration access (editor=%s)', editor => {
  it.each([
    ['CLIENT_UNVERIFIED', 'Device approval required'],
    ['CLIENT_CREDENTIAL_INVALID', 'Pair credential required'],
    ['STRONG_TRUST_REQUIRED', 'Configuration access required']
  ])('explains %s without presenting a different authorization state', async (code, title) => {
    draw(editor, async () => { throw new LensApiError({ code, message: 'Access denied.' }) })
    expect(await screen.findByText(title)).not.toBeNull()
    expect(screen.queryByText('Configuration available')).toBeNull()
  })

  it('shows a transport failure instead of claiming the browser lacks trust', async () => {
    draw(editor, async () => { throw new Error('Core is unavailable.') })
    expect(await screen.findByText('Core is unavailable.')).not.toBeNull()
    expect(screen.queryByText('Configuration access required')).toBeNull()
  })

  it('only requests configuration access after an authenticated response denies it', async () => {
    draw(editor, async () => ({ data: { strong_trust: false } }))
    expect(await screen.findByText('Configuration access required')).not.toBeNull()
    expect(screen.getByText(/issue a new Core Pair credential with configuration access/)).not.toBeNull()
  })

  it('shows a pending check before access is known', () => {
    draw(editor, () => new Promise(() => {}))
    expect(screen.getByText('Checking configuration access…')).not.toBeNull()
    expect(screen.queryByText('Configuration access required')).toBeNull()
  })
})
