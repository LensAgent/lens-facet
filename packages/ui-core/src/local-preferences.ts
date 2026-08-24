import { useSyncExternalStore } from 'react'

export type Appearance = 'light' | 'dark' | 'system'
export type EnterBehavior = 'send' | 'newline'
export type DefaultPermission = 'read_only' | 'workspace_write' | 'external' | 'ask' | 'auto_approve'

export interface LocalPreferences {
  readonly appearance: Appearance
  readonly enterBehavior: EnterBehavior
  readonly defaultPermission: DefaultPermission
  readonly language: string
  readonly workspaceScopePath: string
  readonly capabilityLoadModes: Readonly<Record<string, 'eager' | 'deferred'>>
}

/**
 * Client-local UI preferences (Settings → General, plus `defaultPermission` which
 * moved to sit next to the "Open Workspace" link in `SessionComposer.tsx`, see that
 * file's doc comment). None of these are sent to the backend Config API yet. The
 * backend collaboration requirements track the contracts that can connect them:
 *
 * - `defaultPermission` does not affect task creation yet. The Mode / `policy_preset`
 *   connection needs a backend contract and is tracked as a future requirement.
 * - `language` does not change UI text yet. The localization contract is a future
 *   requirement.
 * - `enterBehavior` currently submits through the existing `AG-02` message flow.
 *   Queue and interrupt semantics require a backend contract and are future
 *   requirements.
 * - `workspaceScopePath` (2026-08-21) is set by the "Confirm" button in
 *   `WorkspaceModal.tsx`'s Browse tab. It is a client-local *starting point* for
 *   the next time the Workspace browser opens and the path shown in the "Open
 *   Workspace" pill. The server-owned Workspace identity and root binding are
 *   tracked in the backend collaboration requirements. Empty string means "start
 *   at the root" (the default, unset state).
 */
const DEFAULT_PREFERENCES: LocalPreferences = {
  appearance: 'system',
  enterBehavior: 'send',
  defaultPermission: 'workspace_write',
  language: 'en',
  workspaceScopePath: '',
  capabilityLoadModes: {}
}

const STORAGE_KEY = 'lens-facet.preferences.v1'
const listeners = new Set<() => void>()
let current: LocalPreferences = readFromStorage()

function readFromStorage(): LocalPreferences {
  if (typeof window === 'undefined') return DEFAULT_PREFERENCES
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (raw === null) return DEFAULT_PREFERENCES
    const parsed: unknown = JSON.parse(raw)
    if (typeof parsed !== 'object' || parsed === null) return DEFAULT_PREFERENCES
    return { ...DEFAULT_PREFERENCES, ...(parsed as Partial<LocalPreferences>) }
  } catch {
    return DEFAULT_PREFERENCES
  }
}

function writeToStorage(preferences: LocalPreferences): void {
  if (typeof window === 'undefined') return
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(preferences))
}

export function getPreferences(): LocalPreferences {
  return current
}

export function setPreferences(patch: Partial<LocalPreferences>): void {
  current = { ...current, ...patch }
  writeToStorage(current)
  for (const listener of listeners) listener()
}

export function subscribePreferences(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function usePreferences(): LocalPreferences {
  return useSyncExternalStore(subscribePreferences, getPreferences, () => DEFAULT_PREFERENCES)
}

/** Resolves `system` against the live media query; `light`/`dark` pass through unchanged. */
export function resolveAppearance(appearance: Appearance): 'light' | 'dark' {
  if (appearance !== 'system') return appearance
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return 'dark'
  return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'
}

/**
 * Decides whether a composer `keydown` should submit, given the user's Enter-key
 * preference. `send`: Enter submits, Shift+Enter inserts a newline (the default,
 * matches most chat UIs). `newline`: Enter inserts a newline, Cmd/Ctrl+Enter submits.
 * An Enter that only confirms an in-progress IME composition (`isComposing`, or the
 * legacy `keyCode` 229 some engines still report) never submits.
 */
export function shouldSubmitOnEnter(event: {
  readonly key: string
  readonly shiftKey: boolean
  readonly metaKey: boolean
  readonly ctrlKey: boolean
  readonly isComposing?: boolean
  readonly keyCode?: number
}, behavior: EnterBehavior): boolean {
  if (event.isComposing === true || event.keyCode === 229) return false
  if (event.key !== 'Enter') return false
  if (behavior === 'send') return !event.shiftKey
  return event.metaKey || event.ctrlKey
}
