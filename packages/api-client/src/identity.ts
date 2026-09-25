export interface BrowserIdentity {
  readonly kind: 'browser'
  readonly fingerprint: string
  readonly clientId: string
}

export interface BrowserFingerprintMaterial {
  readonly browserFamily: string
  readonly vendor: string
  readonly platform: string
  readonly language: string
  readonly languages: readonly string[]
  readonly hardwareConcurrency: number | null
  readonly deviceMemory: number | null
  readonly maxTouchPoints: number
  readonly cookieEnabled: boolean
  readonly timeZone: string | null
  readonly colorDepth: number | null
  readonly pixelDepth: number | null
  readonly webglVendor: string | null
  readonly webglRenderer: string | null
}

export async function createBrowserFingerprint(
  material: BrowserFingerprintMaterial = readBrowserFingerprintMaterial()
): Promise<string> {
  const canonicalMaterial = {
    browserFamily: material.browserFamily,
    vendor: material.vendor,
    platform: material.platform,
    language: material.language,
    languages: [...material.languages],
    hardwareConcurrency: material.hardwareConcurrency,
    deviceMemory: material.deviceMemory,
    maxTouchPoints: material.maxTouchPoints,
    cookieEnabled: material.cookieEnabled,
    timeZone: material.timeZone,
    colorDepth: material.colorDepth,
    pixelDepth: material.pixelDepth,
    webglVendor: material.webglVendor,
    webglRenderer: material.webglRenderer
  }
  const payload = `lens-browser-fingerprint-v2\n${JSON.stringify(canonicalMaterial)}`
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(payload))
  return `browser-fingerprint-v2-${hex(digest)}`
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

export function browserIdentityHeaders(identity: BrowserIdentity, credential?: string): Readonly<Record<string, string>> {
  return {
    ...(credential ? { Authorization: `Bearer ${credential}` } : {}),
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

interface ExtendedNavigator extends Navigator {
  readonly deviceMemory?: number
}

interface DebugRendererInfo {
  readonly UNMASKED_VENDOR_WEBGL: number
  readonly UNMASKED_RENDERER_WEBGL: number
}

function readBrowserFingerprintMaterial(): BrowserFingerprintMaterial {
  const browser = globalThis.navigator as ExtendedNavigator | undefined
  if (browser === undefined) throw new Error('Browser identity requires a browser runtime.')
  const display = globalThis.screen
  const webgl = readWebglMaterial()
  return {
    browserFamily: browserFamily(browser.userAgent),
    vendor: browser.vendor,
    platform: browser.platform,
    language: browser.language,
    languages: [...browser.languages],
    hardwareConcurrency: browser.hardwareConcurrency ?? null,
    deviceMemory: browser.deviceMemory ?? null,
    maxTouchPoints: browser.maxTouchPoints,
    cookieEnabled: browser.cookieEnabled,
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone ?? null,
    colorDepth: display?.colorDepth ?? null,
    pixelDepth: display?.pixelDepth ?? null,
    webglVendor: webgl.vendor,
    webglRenderer: webgl.renderer
  }
}

function browserFamily(userAgent: string): string {
  if (/Edg\//u.test(userAgent)) return 'edge'
  if (/OPR\//u.test(userAgent)) return 'opera'
  if (/FxiOS\//u.test(userAgent) || /Firefox\//u.test(userAgent)) return 'firefox'
  if (/CriOS\//u.test(userAgent) || /Chrome\//u.test(userAgent)) return 'chrome'
  if (/Safari\//u.test(userAgent)) return 'safari'
  return 'other'
}

function readWebglMaterial(): { readonly vendor: string | null; readonly renderer: string | null } {
  if (typeof document === 'undefined') return { vendor: null, renderer: null }
  try {
    const canvas = document.createElement('canvas')
    const context = canvas.getContext('webgl')
    if (context === null) return { vendor: null, renderer: null }
    const debugInfo = context.getExtension('WEBGL_debug_renderer_info') as DebugRendererInfo | null
    if (debugInfo === null) return { vendor: null, renderer: null }
    return {
      vendor: stringValue(context.getParameter(debugInfo.UNMASKED_VENDOR_WEBGL)),
      renderer: stringValue(context.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL))
    }
  } catch {
    return { vendor: null, renderer: null }
  }
}

function stringValue(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null
}

function hex(buffer: ArrayBuffer): string {
  return [...new Uint8Array(buffer)].map((value) => value.toString(16).padStart(2, '0')).join('')
}
