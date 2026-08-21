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
}

/**
 * Client-local UI preferences (Settings → General, plus `defaultPermission` which
 * moved to sit next to the "Open Workspace" link in `SessionComposer.tsx`, see that
 * file's doc comment). None of these are sent to the backend Config API — per
 * `docs/design/webui-chat-redesign-plan.md` Phase 4, only Appearance and Enter-key
 * behavior have a real effect in this build:
 *
 * - `defaultPermission` has no effect on task creation yet, because the Mode /
 *   `policy_preset` selector is out of scope for v1 (see design doc §2). It is stored
 *   so the control isn't lost once that feature is revisited, and the UI must say so
 *   explicitly rather than implying it already changes backend behavior.
 * - `language` does not change any UI text; this build is English-only. Storing it
 *   avoids inventing a working i18n system that doesn't exist.
 * - `enterBehavior` intentionally does not model the mockup's "Queue vs interrupt
 *   while busy" semantics: `AG-02` has no documented "interrupt now" Route, so a
 *   message sent while an Agent is busy is always enqueued as a PendingMessage
 *   (FIFO). The real, honestly-implementable choice here is only which physical key
 *   combination submits the composer.
 * - `workspaceScopePath` (2026-08-21) is set by the "Confirm" button in
 *   `WorkspaceModal.tsx`'s Browse tab — it is a client-local *starting point* for
 *   the next time the Workspace browser opens, and the path shown in the "Open
 *   Workspace" pill in `SessionComposer.tsx`. It is **not** the backend's
 *   `workspaceRoot` and does not change what the server operates on — there is no
 *   Route or config field to do that at all (see `WorkspaceModal.tsx`'s doc
 *   comment). Empty string means "start at the root" (the default, unset state).
 */
const DEFAULT_PREFERENCES: LocalPreferences = {
  appearance: 'system',
  enterBehavior: 'send',
  defaultPermission: 'workspace_write',
  language: 'en',
  workspaceScopePath: ''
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
 */
export function shouldSubmitOnEnter(event: { readonly key: string; readonly shiftKey: boolean; readonly metaKey: boolean; readonly ctrlKey: boolean }, behavior: EnterBehavior): boolean {
  if (event.key !== 'Enter') return false
  if (behavior === 'send') return !event.shiftKey
  return event.metaKey || event.ctrlKey
}
