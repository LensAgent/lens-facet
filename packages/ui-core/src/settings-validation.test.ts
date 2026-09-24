import { describe, expect, it } from 'vitest'
import { DEFAULT_CREDENTIAL_SOURCE, STORED_CREDENTIAL, isEnvVariableName, providerCredential } from './provider-credential.js'

/**
 * A Provider's key reaches the Server one of two ways, and `options.apiKey` accepts both: the key itself, or
 * `{ env }` naming a variable to read it from. The form has to produce exactly one of those, and the cases
 * that matter are the ones where a wrong answer loses a credential instead of showing an error -- writing the
 * placeholder as if it were a key, requiring a key that is already stored and cannot be read back, or
 * rewriting a reference that was never edited and dropping the part of it the form does not model.
 */

describe('environment variable names', () => {
  it('accepts a name', () => {
    for (const name of ['PORTKEY_API_KEY', 'OPENAI_API_KEY', '_private', 'KEY2']) {
      expect(isEnvVariableName(name), name).toBe(true)
    }
  })

  it('rejects a pasted credential', () => {
    // Most formats carry a `-`, which no variable name may hold. `ghp_...` does not, so the check
    // also names the well-known prefixes; shape alone cannot separate those from a real name.
    for (const secret of ['pk-EXAMPLE0000000000000000000000', 'sk-proj-abc123', 'sk-ant-api03-xyz',
      'ghp_abcdef', 'github_pat_11ABC', 'glpat_xxxxx', 'xoxb_123']) {
      expect(isEnvVariableName(secret), secret).toBe(false)
    }
  })

  it('rejects shapes that are not names at all', () => {
    for (const value of ['', ' ', '2KEY', 'my key', 'a.b', 'https://x/y']) {
      expect(isEnvVariableName(value), JSON.stringify(value)).toBe(false)
    }
  })
})

describe('providerCredential in environment-variable mode', () => {
  const base = { source: 'env', key: '', envName: '', storesKey: false } as const

  it('writes a reference when the name is new', () => {
    expect(providerCredential({ ...base, envName: '  OPENAI_API_KEY  ' }))
      .toEqual({ ok: true, keep: false, apiKey: { env: 'OPENAI_API_KEY' } })
  })

  it('leaves an unchanged name untouched rather than rewriting it', () => {
    // Rewriting it as `{ env }` would drop `optional`, turning a credential the Server tolerates being unset
    // into one whose absence fails a Run. Not writing the field at all is what preserves it.
    expect(providerCredential({ ...base, envName: 'OPENAI_API_KEY', currentEnvName: 'OPENAI_API_KEY' }))
      .toEqual({ ok: true, keep: true })
  })

  it('requires a name', () => {
    expect(providerCredential({ ...base, envName: '   ' }).ok).toBe(false)
  })

  it('points at the key field when a key is pasted into the name', () => {
    const result = providerCredential({ ...base, envName: 'sk-proj-abc123' })
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.message).toContain('Paste an API key')
  })
})

describe('providerCredential in pasted-key mode', () => {
  const base = { source: 'key', key: '', envName: '', storesKey: false } as const

  it('stores the key, trimmed', () => {
    // A pasted key routinely carries a trailing newline.
    expect(providerCredential({ ...base, key: '  sk-proj-abc123\n' }))
      .toEqual({ ok: true, keep: false, apiKey: 'sk-proj-abc123' })
  })

  it('requires a key on a new provider, which has nothing to keep', () => {
    expect(providerCredential({ ...base, key: '' }).ok).toBe(false)
  })

  it('still requires a key on a new provider that has a name typed but not yet saved', () => {
    // `envName` is form state; only `currentEnvName` is a credential that exists.
    expect(providerCredential({ ...base, key: '', envName: 'OPENAI_API_KEY' }).ok).toBe(false)
  })

  it('keeps a stored key when the field is left blank', () => {
    // The Server never sends the key back, so blank cannot mean "clear it".
    expect(providerCredential({ ...base, key: '', storesKey: true })).toEqual({ ok: true, keep: true })
  })

  it('replaces a stored key when a new one is typed', () => {
    expect(providerCredential({ ...base, key: 'sk-renewed', storesKey: true }))
      .toEqual({ ok: true, keep: false, apiKey: 'sk-renewed' })
  })

  it('keeps an environment reference when the field is left blank', () => {
    // This is the case the default source creates: a Provider reading its key from a variable opens here with
    // nothing to type, so saving an unrelated field must not demand a credential it does not need.
    expect(providerCredential({ ...base, key: '', envName: 'OPENAI_API_KEY', currentEnvName: 'OPENAI_API_KEY' }))
      .toEqual({ ok: true, keep: true })
  })

  it('replaces an environment reference when a key is typed', () => {
    expect(providerCredential({ ...base, key: 'sk-pasted', envName: 'OPENAI_API_KEY', currentEnvName: 'OPENAI_API_KEY' }))
      .toEqual({ ok: true, keep: false, apiKey: 'sk-pasted' })
  })

  it('refuses the placeholder typed as a key', () => {
    // Accepting it would ask the Server to restore the key it already holds while the operator believes they
    // had set a new one -- a silent no-op on the one field where that is unacceptable.
    expect(providerCredential({ ...base, key: STORED_CREDENTIAL, storesKey: true }).ok).toBe(false)
  })
})

describe('DEFAULT_CREDENTIAL_SOURCE', () => {
  it('opens on the pasted key, the only source completable from this page', () => {
    expect(DEFAULT_CREDENTIAL_SOURCE).toBe('key')
  })
})
