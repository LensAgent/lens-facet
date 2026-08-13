export interface BrowserIdentity {
  readonly kind: 'browser'
  readonly fingerprint: string
  readonly clientId: string
}

export function createBrowserFingerprint(): string {
  return `browser-${crypto.randomUUID()}`
}

export async function createBrowserIdentity(fingerprint: string): Promise<BrowserIdentity> {
  const normalized = fingerprint.trim()
  if (normalized.length === 0 || new TextEncoder().encode(normalized).byteLength > 1024) {
    throw new TypeError('The browser fingerprint must contain 1 to 1024 UTF-8 bytes.')
  }
  const payload = `lens-client-id-v1\nkind=browser\nbrowser_fingerprint_b64=${base64Url(normalized)}`
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(payload))
  return {
    kind: 'browser',
    fingerprint: normalized,
    clientId: `sha256:${hex(digest)}`
  }
}

export function browserIdentityHeaders(identity: BrowserIdentity): Readonly<Record<string, string>> {
  return {
    'X-Lens-Client-Kind': 'browser',
    'X-Lens-Browser-Fingerprint': identity.fingerprint
  }
}

function base64Url(value: string): string {
  const bytes = new TextEncoder().encode(value)
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/u, '')
}

function hex(buffer: ArrayBuffer): string {
  return [...new Uint8Array(buffer)].map((value) => value.toString(16).padStart(2, '0')).join('')
}
