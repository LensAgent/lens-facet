import { describe, expect, it } from 'vitest'
import { LensApiClient } from './client.js'

const identity = { kind: 'browser' as const, fingerprint: 'test', clientId: 'client-one' }
const token = 'a'.repeat(43)

function storage() {
  const values = new Map<string, string>()
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value) },
    removeItem: (key: string) => { values.delete(key) }
  }
}

describe('browser Pair credential persistence', () => {
  it('restores a saved credential when the client is recreated and clears it explicitly', () => {
    const credentialStorage = storage()
    const input = { identity, baseUrl: 'https://core.example', credentialStorage }
    new LensApiClient(input).setPairCredential(token)
    expect(credentialStorage.getItem('lens-facet.pair-credential:https://core.example:client-one')).toBe(token)
    const restored = new LensApiClient(input)
    // Restoration validates and writes the credential using the same endpoint safety checks.
    expect(credentialStorage.getItem('lens-facet.pair-credential:https://core.example:client-one')).toBe(token)
    restored.setPairCredential('')
    expect(credentialStorage.getItem('lens-facet.pair-credential:https://core.example:client-one')).toBeNull()
  })

  it('isolates credentials by endpoint and browser identity', () => {
    const credentialStorage = storage()
    new LensApiClient({ identity, baseUrl: 'https://one.example', credentialStorage }).setPairCredential(token)
    new LensApiClient({ identity, baseUrl: 'https://two.example', credentialStorage }).setPairCredential('')
    new LensApiClient({ identity: { ...identity, clientId: 'client-two' }, baseUrl: 'https://one.example', credentialStorage }).setPairCredential('')
    expect(credentialStorage.getItem('lens-facet.pair-credential:https://one.example:client-one')).toBe(token)
  })

  it('discards malformed stored credentials', () => {
    const credentialStorage = storage()
    const key = 'lens-facet.pair-credential:https://core.example:client-one'
    credentialStorage.setItem(key, 'invalid')
    new LensApiClient({ identity, baseUrl: 'https://core.example', credentialStorage })
    expect(credentialStorage.getItem(key)).toBeNull()
  })
})
