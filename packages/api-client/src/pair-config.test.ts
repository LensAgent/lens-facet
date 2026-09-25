import { afterEach, expect, it, vi } from 'vitest'
import { LensApiClient } from './client.js'
import { ROUTE_BY_ID } from './routes.js'
import { consumeSse } from './sse.js'

afterEach(() => vi.unstubAllGlobals())

it('sends an in-memory Pair credential but never logs configuration source', async () => {
  const identity = { kind: 'browser' as const, clientId: 'fixture', fingerprint: 'fixture' }
  const client = new LensApiClient({ identity })
  const credential = 'a'.repeat(43)
  client.setPairCredential(credential)
  const logs: unknown[] = []
  client.subscribeLogs(entry => logs.push(entry))
  const transport = vi.fn<typeof fetch>(async () => new Response(JSON.stringify({ data: { content: 'private fixture content', file_digest: 'digest' }, correlation_id: 'test' }), { status: 200 }))
  vi.stubGlobal('fetch', transport)
  const route = ROUTE_BY_ID.get('CFG-06')
  if (!route) throw new Error('Missing route')
  const response = await client.request<{ content: string }>({ route, path: { file_id: 'pair' }, body: { content: 'private fixture content', expected_file_digest: 'digest' } })
  expect(response.data.content).toBe('private fixture content')
  const init = transport.mock.calls[0]?.[1] as RequestInit | undefined
  expect(new Headers(init?.headers).get('Authorization')).toBe(`Bearer ${credential}`)
  expect(JSON.stringify(logs)).not.toContain('private fixture content')
  expect(JSON.stringify(logs)).not.toContain(credential)
  client.setPairCredential('')
  await client.request({ route, path: { file_id: 'pair' }, body: {} })
  const next = transport.mock.calls[1]?.[1] as RequestInit | undefined
  expect(new Headers(next?.headers).has('Authorization')).toBe(false)
})

it('uses the same credential for SSE without putting it in the URL', async () => {
  const transport = vi.fn<typeof fetch>(async () => new Response('', { status: 401 }))
  vi.stubGlobal('fetch', transport)
  const credential = 'b'.repeat(43)
  await expect(consumeSse({ url: '/api/v1/events', identity: { kind: 'browser', clientId: 'fixture', fingerprint: 'fixture' }, credential, signal: new AbortController().signal }, { onEvent() {} })).rejects.toThrow()
  expect(transport.mock.calls[0]?.[0]).toBe('/api/v1/events')
  const init = transport.mock.calls[0]?.[1] as RequestInit | undefined
  expect(new Headers(init?.headers).get('Authorization')).toBe(`Bearer ${credential}`)
})


it('refuses to send a Pair credential to a remote plaintext endpoint', () => {
  const identity = { kind: 'browser' as const, clientId: 'fixture', fingerprint: 'fixture' }
  const client = new LensApiClient({ baseUrl: 'http://example.invalid', identity })
  expect(() => client.setPairCredential('a'.repeat(43))).toThrow('HTTPS')
  expect(() => client.setPairCredential('')).not.toThrow()
})
