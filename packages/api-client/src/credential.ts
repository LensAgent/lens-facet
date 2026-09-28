/**
 * The Pair credential this browser presents to Core.
 *
 * Core requires one on every API request from `facet-core-api` 5 onward: being a verified client is no longer
 * sufficient. The token is issued out of band -- somebody runs Core's pair command and reads it off the terminal
 * -- so the browser's job is only to hold the one it was given and send it.
 *
 * Kept per client id. A credential is issued for one client, and this browser's identity is derived from a
 * fingerprint that changes with the origin it is reached on, so a single stored value would be sent to Core under
 * an identity it was never issued for and rejected with no hint as to why.
 */

const PREFIX = 'lens.pair.credential.'

/**
 * The shape Core will accept: 43 characters of base64url, which is a 256-bit token.
 *
 * Checked here as well as there so a truncated paste is reported as a bad credential while the user still has the
 * terminal open, rather than arriving as an indistinguishable 401 on the next request.
 */
export function isCredentialShaped(token: string): boolean {
  return /^[A-Za-z0-9_-]{43}$/u.test(token)
}

/**
 * Falls back to memory when the browser refuses storage.
 *
 * Private-browsing modes throw on `localStorage` access rather than returning null. A credential that lasts for
 * the session is far better than a page that cannot start, and the user can paste it again next time.
 */
const memory = new Map<string, string>()

function storage(): Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null {
  try {
    const candidate = globalThis.localStorage
    // Touched rather than merely tested: Safari's private mode throws on write, not on access.
    const probe = `${PREFIX}probe`
    candidate.setItem(probe, '1')
    candidate.removeItem(probe)
    return candidate
  } catch {
    return null
  }
}

export function readCredential(clientId: string): string | null {
  const key = `${PREFIX}${clientId}`
  const store = storage()
  const value = store === null ? memory.get(key) ?? null : store.getItem(key)
  // A stored value that no longer matches the expected shape is treated as absent. It cannot work, and carrying
  // it forward would produce a 401 the user has no way to connect to anything they did.
  return value !== null && isCredentialShaped(value) ? value : null
}

export function writeCredential(clientId: string, token: string): void {
  if (!isCredentialShaped(token)) throw new Error('A Pair credential is 43 characters of letters, digits, hyphen and underscore.')
  const key = `${PREFIX}${clientId}`
  const store = storage()
  if (store === null) memory.set(key, token)
  else store.setItem(key, token)
}

export function clearCredential(clientId: string): void {
  const key = `${PREFIX}${clientId}`
  const store = storage()
  if (store === null) memory.delete(key)
  else store.removeItem(key)
}
