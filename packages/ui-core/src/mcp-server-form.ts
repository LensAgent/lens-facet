/**
 * Input handling for the MCP server form.
 *
 * A server needs an endpoint and, in practice, a credential. The Server ID is neither -- it is the
 * namespace its tools appear under (`mcp:<id>/<tool>`) -- so it is derived from the endpoint and left
 * editable rather than demanded up front.
 */
const ID_ALLOWED = /[^a-z0-9._-]+/gu
const NOISE = new Set(['api', 'mcp', 'www', 'server'])

/** A Server ID derived from an endpoint: the host's most specific meaningful label. */
export function deriveServerId(endpoint: string, taken: readonly string[] = []): string {
  let host = ''
  try {
    host = new URL(endpoint.trim()).hostname
  } catch {
    host = endpoint.trim().replace(/^[a-z]+:\/\//u, '').split('/')[0] ?? ''
  }
  const labels = host.toLowerCase().split('.').filter((label) => label.length > 0)
  // Drop the public suffix and the parts that name a protocol rather than a service.
  const meaningful = labels.slice(0, Math.max(1, labels.length - 1)).filter((label) => !NOISE.has(label))
  const base = (meaningful.at(-1) ?? labels[0] ?? '').replace(ID_ALLOWED, '-').replace(/^-+|-+$/gu, '')
  if (base.length === 0) return ''
  if (!taken.includes(base)) return base
  for (let suffix = 2; suffix < 100; suffix += 1) {
    const candidate = `${base}-${suffix}`
    if (!taken.includes(candidate)) return candidate
  }
  return base
}

/**
 * The headers a typed token becomes. `Authorization: Bearer <token>` is the convention HTTP MCP
 * servers use; a server wanting a different header name still has the per-header editor.
 */
export function tokenHeaders(token: string): Readonly<Record<string, string>> {
  const trimmed = token.trim()
  if (trimmed.length === 0) return {}
  // A token pasted with its scheme already attached must not gain a second one.
  const value = /^(?:bearer|token)\s/iu.test(trimmed) ? trimmed : `Bearer ${trimmed}`
  return { Authorization: value }
}
