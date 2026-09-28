// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { LensApiClient } from './client.js'
import { clearCredential, isCredentialShaped, readCredential, writeCredential } from './credential.js'

/**
 * Holding and sending the Pair credential Core requires from `facet-core-api` 5 onward.
 *
 * Before this, Facet sent browser identity headers and nothing else, so every request to a Core on 5 was refused
 * with `CLIENT_CREDENTIAL_INVALID`. The protocol numbers were reporting that honestly -- Facet declared 4 -- and
 * raising the number without this would have turned a visible mismatch into a silent 401.
 */
const IDENTITY = { kind: 'browser', fingerprint: 'fp', clientId: 'sha256:abc' } as const
const OTHER = { kind: 'browser', fingerprint: 'fp2', clientId: 'sha256:def' } as const
const TOKEN = 'A'.repeat(43)
const TOKEN2 = 'B'.repeat(43)

// happy-dom gives a real localStorage, which is what this module uses when the browser allows it. Cleared
// between tests so none of them can pass on a value another one left behind.
beforeEach(() => { globalThis.localStorage.clear() })
afterEach(() => { globalThis.localStorage.clear() })

describe('isCredentialShaped', () => {
  it('accepts what Core issues: 43 characters of base64url', () => {
    expect(isCredentialShaped(TOKEN)).toBe(true)
    expect(isCredentialShaped('aZ0_-'.repeat(8) + 'abc')).toBe(true)
  })

  it('rejects a truncated or padded paste, which is the common mistake', () => {
    // Caught here so it is reported while the terminal is still open, rather than as a 401 later.
    for (const bad of ['', 'A'.repeat(42), 'A'.repeat(44), `${'A'.repeat(42)}=`, `${'A'.repeat(42)} `]) {
      expect(isCredentialShaped(bad)).toBe(false)
    }
  })
})

describe('credential storage', () => {
  it('keeps a credential per client id', () => {
    // The browser's identity changes with the origin it is reached on, and a credential is issued for one
    // identity. A single shared slot would send the wrong token under the wrong id.
    writeCredential(IDENTITY.clientId, TOKEN)
    writeCredential(OTHER.clientId, TOKEN2)
    expect(readCredential(IDENTITY.clientId)).toBe(TOKEN)
    expect(readCredential(OTHER.clientId)).toBe(TOKEN2)
  })

  it('reports nothing for a client it has never seen', () => {
    expect(readCredential('sha256:unknown')).toBeNull()
  })

  it('ignores a stored value that could never work', () => {
    globalThis.localStorage.setItem(`lens.pair.credential.${IDENTITY.clientId}`, 'nonsense')
    expect(readCredential(IDENTITY.clientId)).toBeNull()
  })

  it('refuses to store something Core would reject', () => {
    expect(() => writeCredential(IDENTITY.clientId, 'too-short')).toThrow(/43 characters/u)
    expect(readCredential(IDENTITY.clientId)).toBeNull()
  })

  it('forgets one on request', () => {
    writeCredential(IDENTITY.clientId, TOKEN)
    clearCredential(IDENTITY.clientId)
    expect(readCredential(IDENTITY.clientId)).toBeNull()
  })
})

describe('LensApiClient credential', () => {
  it('loads a stored credential so a reload does not send the user back to the terminal', () => {
    writeCredential(IDENTITY.clientId, TOKEN)
    const client = new LensApiClient({ identity: IDENTITY as never })
    expect(client.credential).toBe(TOKEN)
  })

  it('starts with none when nothing is stored', () => {
    expect(new LensApiClient({ identity: IDENTITY as never }).credential).toBeNull()
  })

  it('records one, and keeps it across a new client for the same identity', () => {
    const client = new LensApiClient({ identity: IDENTITY as never })
    client.setCredential(TOKEN)
    expect(client.credential).toBe(TOKEN)
    expect(new LensApiClient({ identity: IDENTITY as never }).credential).toBe(TOKEN)
  })

  it('trims a pasted value, because a copied token often carries whitespace', () => {
    const client = new LensApiClient({ identity: IDENTITY as never })
    client.setCredential(`  ${TOKEN}\n`)
    expect(client.credential).toBe(TOKEN)
  })

  it('rejects a malformed value without forgetting the working one', () => {
    const client = new LensApiClient({ identity: IDENTITY as never })
    client.setCredential(TOKEN)
    expect(() => client.setCredential('short')).toThrow(/43 characters/u)
    expect(client.credential).toBe(TOKEN)
  })

  it('forgets one when given nothing', () => {
    const client = new LensApiClient({ identity: IDENTITY as never })
    client.setCredential(TOKEN)
    client.setCredential(null)
    expect(client.credential).toBeNull()
    expect(readCredential(IDENTITY.clientId)).toBeNull()
  })

  it('sends it as a Bearer header, and sends no header without one', async () => {
    const seen: Array<Record<string, string>> = []
    const original = globalThis.fetch
    globalThis.fetch = (async (_url: string, init?: RequestInit) => {
      seen.push({ ...(init?.headers as Record<string, string>) })
      return new Response(JSON.stringify({ data: {} }), { status: 200, headers: { 'content-type': 'application/json' } })
    }) as typeof fetch
    try {
      const client = new LensApiClient({ identity: IDENTITY as never })
      await client.request({ route: { id: 'HL-01', method: 'GET', path: '/health/live', response: 'json' } as never }).catch(() => undefined)
      expect(seen[0]?.Authorization).toBeUndefined()

      client.setCredential(TOKEN)
      await client.request({ route: { id: 'HL-01', method: 'GET', path: '/health/live', response: 'json' } as never }).catch(() => undefined)
      expect(seen[1]?.Authorization).toBe(`Bearer ${TOKEN}`)
    } finally {
      globalThis.fetch = original
    }
  })
})
