import { describe, expect, it } from 'vitest'
import { browserIdentityHeaders, createBrowserFingerprint, createBrowserIdentity, type BrowserFingerprintMaterial } from './identity.js'

describe('browser identity', () => {
  const material: BrowserFingerprintMaterial = {
    browserFamily: 'chrome',
    vendor: 'Google Inc.',
    platform: 'Win32',
    language: 'zh-CN',
    languages: ['zh-CN', 'en-US'],
    hardwareConcurrency: 16,
    deviceMemory: 16,
    maxTouchPoints: 0,
    cookieEnabled: true,
    timeZone: 'Asia/Shanghai',
    colorDepth: 24,
    pixelDepth: 24,
    webglVendor: 'Google Inc.',
    webglRenderer: 'ANGLE (NVIDIA)'
  }

  it('derives the same fingerprint from the same browser material without randomness', async () => {
    const first = await createBrowserFingerprint(material)
    const second = await createBrowserFingerprint(material)

    expect(first).toBe(second)
    expect(first).toMatch(/^browser-fingerprint-v2-[0-9a-f]{64}$/u)
  })

  it('matches the lens-core browser client digest contract', async () => {
    const identity = await createBrowserIdentity('facet-test-browser')
    expect(identity.clientId).toBe('sha256:36c5a036afd1e2c6e62c258993dc1bfc9ecd20a80e1d0bddfd1102e65e62466a')
    expect(browserIdentityHeaders(identity)).toEqual({
      'X-Lens-Client-Kind': 'browser',
      'X-Lens-Browser-Fingerprint': 'facet-test-browser'
    })
  })
})
