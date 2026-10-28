import { afterEach, describe, expect, it, vi } from 'vitest'
import { LensApiClient } from './client.js'

const identity = { kind: 'browser' as const, fingerprint: 'test', clientId: 'client-one' }
const token = 'a'.repeat(43)
const storageKey = 'lens-facet.pair-credential:https://core.example:client-one'
function storage() {
  const values = new Map<string, string>()
  return { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value) }, removeItem: (key: string) => { values.delete(key) } }
}
afterEach(() => vi.unstubAllGlobals())

describe('legacy browser credential migration', () => {
  it('uses the old bearer only until Core has installed an active cookie', async () => {
    const credentialStorage = storage()
    credentialStorage.setItem(storageKey, token)
    const transport = vi.fn<typeof fetch>(async () => new Response(JSON.stringify({ data: { status: 'active' }, correlation_id: 'migration' })))
    vi.stubGlobal('fetch', transport)
    const client = new LensApiClient({ identity, baseUrl: 'https://core.example', credentialStorage })
    await client.ensurePaired()
    expect(new Headers(transport.mock.calls[0]?.[1]?.headers).get('authorization')).toBe(`Bearer ${token}`)
    expect(credentialStorage.getItem(storageKey)).toBeNull()
    await client.pairingStatus()
    expect(new Headers(transport.mock.calls[1]?.[1]?.headers).has('authorization')).toBe(false)
  })

  it('keeps the old credential after a transport failure so migration can be retried', async () => {
    const credentialStorage = storage()
    credentialStorage.setItem(storageKey, token)
    vi.stubGlobal('fetch', vi.fn<typeof fetch>(async () => { throw new Error('offline') }))
    await expect(new LensApiClient({ identity, baseUrl: 'https://core.example', credentialStorage }).ensurePaired()).rejects.toThrow()
    expect(credentialStorage.getItem(storageKey)).toBe(token)
  })

  it('discards malformed saved credentials without changing another Core entry', () => {
    const credentialStorage = storage()
    credentialStorage.setItem(storageKey, 'invalid')
    credentialStorage.setItem('another-core', token)
    new LensApiClient({ identity, baseUrl: 'https://core.example', credentialStorage })
    expect(credentialStorage.getItem(storageKey)).toBeNull()
    expect(credentialStorage.getItem('another-core')).toBe(token)
  })
})
