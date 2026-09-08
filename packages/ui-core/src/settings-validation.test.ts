import { describe, expect, it } from 'vitest'
import { isEnvVariableName } from './SettingsModels.js'

/**
 * The provider form's "API key environment variable" field holds the *name* of a variable the
 * Server reads the credential from. The config schema accepts any string there, so pasting the key
 * itself is stored as a variable name: the Server then looks up a variable that cannot exist and
 * the first Run fails with `MODEL_CREDENTIAL_MISSING`, while the key sits in the config file and is
 * served by the config Route. This pins the check that rejects it.
 */

describe('provider credential field', () => {
  it('accepts an environment variable name', () => {
    for (const name of ['PORTKEY_API_KEY', 'OPENAI_API_KEY', '_private', 'KEY2']) {
      expect(isEnvVariableName(name), name).toBe(true)
    }
  })

  it('rejects a pasted credential', () => {
    // Most formats carry a `-`, which no variable name may hold. `ghp_...` does not, so the check
    // also names the well-known prefixes; shape alone cannot separate those from a real name.
    for (const secret of ['pk-HfTHxf9N4Rnas9Tee46wsasyXjXk', 'sk-proj-abc123', 'sk-ant-api03-xyz',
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
