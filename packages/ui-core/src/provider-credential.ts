/**
 * How a Provider's API key reaches the Server.
 *
 * The config schema has always accepted either shape: `providers.<id>.options.apiKey` is a union of a
 * string and `{ env }`. The difference is only where the credential lives.
 *
 * `key` stores the credential in the config file. The Server replaces it with a placeholder on every read,
 * so it is never returned to this page, and puts the stored value back when the placeholder is written
 * back -- which is what makes renewing a key a matter of typing the new one over it. The file is
 * owner-only, but it is still plaintext on the host, readable by anything running as that account.
 *
 * `env` stores only the *name* of an environment variable, so the credential never enters the file at all.
 * That is the safer option on a shared machine, and the only one that keeps the key out of reach of an
 * Agent with shell access. It cannot be completed from this page, though: someone has to set the variable
 * in the Server's environment and restart it, which is why it is not the default.
 */
export type CredentialSource = 'env' | 'key'

/**
 * What the Server renders in place of a stored credential, and reads back as "keep the one you hold".
 *
 * Writing this value is how the form saves an unrelated field without knowing the key. It has to match
 * `redact`/`restoreSecrets` in `lens-core/src/config/runtime.ts` exactly; a mismatch would persist the
 * placeholder as the credential.
 */
export const STORED_CREDENTIAL = '[redacted]'

/**
 * An environment variable name. Most credential formats carry a character no name may hold (`-`, `.`), so
 * this alone rejects them.
 */
const ENV_VARIABLE_SHAPE = /^[A-Za-z_][A-Za-z0-9_]*$/u

/**
 * Prefixes of credential formats that are otherwise shaped like a name -- a GitHub token is `ghp_...`,
 * which is a legal variable name. Shape cannot separate those from a real name, so the well-known ones are
 * named here. This list is necessarily incomplete: it catches the formats worth catching, not every
 * possible secret.
 */
const CREDENTIAL_PREFIXES = ['ghp_', 'gho_', 'ghs_', 'github_pat_', 'sk_', 'pk_', 'rk_', 'xoxb_', 'xoxp_', 'glpat_']

/** True when the value is usable as the name of an environment variable. */
export function isEnvVariableName(value: string): boolean {
  const trimmed = value.trim()
  if (!ENV_VARIABLE_SHAPE.test(trimmed)) return false
  const lower = trimmed.toLowerCase()
  return !CREDENTIAL_PREFIXES.some((prefix) => lower.startsWith(prefix))
}

/**
 * What a saved Provider's `options.apiKey` should become, or why the form cannot be saved.
 *
 * `keep` means "do not write this field at all", which is not the same as writing back what was read. The
 * caller merges over the Provider's existing options, so leaving the field alone preserves whatever it held
 * -- including parts of it this form does not model. Reconstructing the value instead dropped `optional`
 * from an environment reference, which silently turned a credential the Server tolerates being unset into
 * one whose absence fails a Run with MODEL_CREDENTIAL_MISSING.
 */
export type CredentialResult =
  | { readonly ok: true; readonly keep: true }
  | { readonly ok: true; readonly keep: false; readonly apiKey: string | { readonly env: string; readonly optional?: boolean } }
  | { readonly ok: false; readonly message: string }

export interface CredentialInput {
  readonly source: CredentialSource
  /** The key as typed. Empty means "leave the credential alone", which only a new Provider cannot do. */
  readonly key: string
  /** The variable name as typed, which starts out as the one the Provider already reads. */
  readonly envName: string
  /** Whether the Server already holds a literal key for this Provider. False for a new Provider. */
  readonly storesKey: boolean
  /** The variable the Provider reads today, so an unchanged name can be left untouched rather than rewritten. */
  readonly currentEnvName?: string
}

/** Whether this Provider already has a credential of either shape. False only for a new one. */
function hasCredential(input: CredentialInput): boolean {
  return input.storesKey || (input.currentEnvName ?? '').length > 0
}

export function providerCredential(input: CredentialInput): CredentialResult {
  if (input.source === 'env') {
    const name = input.envName.trim()
    if (name.length === 0) return { ok: false, message: 'An environment variable name is required.' }
    // Pasting the key into the name field is silently accepted by the config schema, and the Server then
    // looks up a variable that cannot exist -- a failure that surfaces only as MODEL_CREDENTIAL_MISSING on
    // the first Run, with the key now sitting in the file under a name nothing reads. There is a field for
    // the key itself, so this points at it rather than just refusing.
    if (!isEnvVariableName(name)) {
      return { ok: false, message: 'This is the name of an environment variable, such as OPENAI_API_KEY, not the key. To store the key itself, switch the credential source to "Paste an API key".' }
    }
    // An unchanged name is not an edit, so the reference is left exactly as it is -- `optional` included.
    if (name === input.currentEnvName) return { ok: true, keep: true }
    return { ok: true, keep: false, apiKey: { env: name } }
  }
  const key = input.key.trim()
  // Typing over whatever is configured replaces it; this is the renewal path, and also how a Provider moves
  // off an environment variable.
  if (key.length > 0) {
    // The placeholder is how "keep what you hold" is expressed on the wire, so accepting it as a key would
    // ask the Server to restore the value it already has while the operator believes they set a new one.
    if (key === STORED_CREDENTIAL) return { ok: false, message: `"${STORED_CREDENTIAL}" is the placeholder shown in place of a stored key, not a key. Paste the real one, or leave the field blank to keep the stored key.` }
    return { ok: true, keep: false, apiKey: key }
  }
  // Blank means "do not touch the credential", and it has to hold for both shapes.
  //
  // Only the stored-key case used to be handled, which was enough while the form opened on whichever source
  // the Provider already used. It is not enough now that it always opens on `key`: a Provider reading its key
  // from a variable would be asked for a key it does not need, so editing its Base URL would be blocked
  // behind pasting a credential. The field is empty because there is nothing to show, not because the
  // credential was cleared.
  if (hasCredential(input)) return { ok: true, keep: true }
  return { ok: false, message: 'An API key is required. Paste the key, or switch the credential source to an environment variable.' }
}

/**
 * The source the editor opens on, for every Provider.
 *
 * Pasting the key is the only path someone can finish from this page: naming a variable also requires shell
 * access to the host and a restart, so it is the deliberate choice rather than the starting point.
 *
 * This deliberately does not reflect what a Provider currently uses. Opening on the configured source was
 * more truthful about the Provider and worse to use -- every key renewal on an environment-backed Provider
 * began by changing a dropdown. What keeps it honest instead is that blank never changes the credential
 * (`providerCredential`) and the field's own description names the variable still in use, so nothing is
 * hidden and nothing is silently replaced.
 */
export const DEFAULT_CREDENTIAL_SOURCE: CredentialSource = 'key'
