import { afterEach, describe, expect, it, vi } from 'vitest'
import type { PairStatus } from '@lens/contracts-types'
import { LensApiClient } from './client.js'
import { ROUTE_BY_ID } from './routes.js'
import { consumeSse } from './sse.js'

const identity = { kind: 'browser' as const, clientId: 'fixture', fingerprint: 'fixture' }
const state = (status: PairStatus['status'], request_id: string | null = null): PairStatus => ({ client_id: 'fixture', status, request_id, expires_at: null, auth_epoch: 1, policy_revision: 1, permissions: [], project_ids: [] })
const response = (data: unknown) => new Response(JSON.stringify({ data, correlation_id: 'test' }), { status: 200 })
afterEach(() => vi.unstubAllGlobals())

it('confirms receipt before waiting for approval, then connects with cookies', async () => {
  const states = [state('unpaired'), state('confirm_required', 'request-one'), state('pending', 'request-one'), state('active', 'request-one')]
  const transport = vi.fn<typeof fetch>(async () => response(states.shift()))
  vi.stubGlobal('fetch', transport)
  const client = new LensApiClient({ identity })
  await expect(client.ensurePaired()).rejects.toMatchObject({ code: 'CLIENT_UNVERIFIED' })
  await expect(client.ensurePaired()).resolves.toMatchObject({ status: 'active' })
  expect(transport.mock.calls.map(([url]) => url)).toEqual(['/api/v1/pair/status', '/api/v1/pair/start', '/api/v1/pair/confirm', '/api/v1/pair/status'])
  expect(JSON.parse(String(transport.mock.calls[2]?.[1]?.body))).toEqual({ request_id: 'request-one' })
  for (const [, init] of transport.mock.calls) {
    expect(init?.credentials).toBe('include')
    expect(new Headers(init?.headers).has('Authorization')).toBe(false)
  }
})

it('resumes a confirmed-cookie request after a lost start response', async () => {
  const states = [state('confirm_required', 'existing'), state('active', 'existing')]
  const transport = vi.fn<typeof fetch>(async () => response(states.shift()))
  vi.stubGlobal('fetch', transport)
  await expect(new LensApiClient({ identity }).ensurePaired()).resolves.toMatchObject({ status: 'active' })
  expect(transport.mock.calls.map(([url]) => url)).toEqual(['/api/v1/pair/status', '/api/v1/pair/confirm'])
})

describe.each([['revoked', 'CLIENT_REVOKED'], ['recovery_required', 'CLIENT_PAIR_RECOVERY_REQUIRED']] as const)('%s pairing', (status, code) => {
  it('never creates a replacement request to bypass the existing identity', async () => {
    const transport = vi.fn<typeof fetch>(async () => response(state(status)))
    vi.stubGlobal('fetch', transport)
    await expect(new LensApiClient({ identity }).ensurePaired()).rejects.toMatchObject({ code, retryable: false })
    expect(transport).toHaveBeenCalledTimes(1)
  })
})

it('forgets the browser through the cookie-clearing endpoint', async () => {
  const transport = vi.fn<typeof fetch>(async () => response({ status: 'unpaired' }))
  vi.stubGlobal('fetch', transport)
  await new LensApiClient({ identity }).forgetPairing()
  expect(transport.mock.calls[0]?.[0]).toBe('/api/v1/pair/logout')
  expect(transport.mock.calls[0]?.[1]?.credentials).toBe('include')
})

it('uses cookies for SSE without placing credentials in its URL', async () => {
  const transport = vi.fn<typeof fetch>(async () => new Response('', { status: 401 }))
  vi.stubGlobal('fetch', transport)
  await expect(consumeSse({ url: '/api/v1/events', identity, signal: new AbortController().signal }, { onEvent() {} })).rejects.toThrow()
  expect(transport.mock.calls[0]?.[0]).toBe('/api/v1/events')
  expect(transport.mock.calls[0]?.[1]?.credentials).toBe('include')
})

it('refuses remote plaintext before sending a request', async () => {
  const transport = vi.fn<typeof fetch>()
  vi.stubGlobal('fetch', transport)
  const client = new LensApiClient({ baseUrl: 'http://example.invalid', identity })
  await expect(client.ensurePaired()).rejects.toThrow('HTTPS')
  expect(transport).not.toHaveBeenCalled()
})

it('does not log configuration source', async () => {
  vi.stubGlobal('fetch', vi.fn<typeof fetch>(async () => response({ content: 'private fixture content', file_digest: 'digest' })))
  const client = new LensApiClient({ identity })
  const logs: unknown[] = []
  client.subscribeLogs(entry => logs.push(entry))
  const route = ROUTE_BY_ID.get('CFG-06')!
  await client.request({ route, path: { file_id: 'pair' }, body: { content: 'private fixture content', expected_file_digest: 'digest' } })
  expect(JSON.stringify(logs)).not.toContain('private fixture content')
})
