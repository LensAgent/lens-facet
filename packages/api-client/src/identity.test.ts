import { describe, expect, it } from 'vitest'
import { browserIdentityHeaders, createBrowserIdentity } from './identity.js'

describe('browser identity', () => {
  it('matches the lens-core browser client digest contract', async () => {
    const identity = await createBrowserIdentity('facet-test-browser')
    expect(identity.clientId).toBe('sha256:36c5a036afd1e2c6e62c258993dc1bfc9ecd20a80e1d0bddfd1102e65e62466a')
    expect(browserIdentityHeaders(identity)).toEqual({
      'X-Lens-Client-Kind': 'browser',
      'X-Lens-Browser-Fingerprint': 'facet-test-browser'
    })
  })
})
