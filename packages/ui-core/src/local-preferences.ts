import { useSyncExternalStore } from 'react'

export type Appearance = 'light' | 'dark' | 'system'
export type EnterBehavior = 'send' | 'newline'

export interface LocalPreferences {
  readonly appearance: Appearance
  readonly enterBehavior: EnterBehavior
  readonly language: string
  readonly backgroundOpacity: number
  readonly activeProjectId: string | null
  readonly activeWorkspaceByProject: Readonly<Record<string, string>>
  readonly workspaceBrowsePaths: Readonly<Record<string, string>>
  readonly pinnedProjectIds: readonly string[]
  readonly modelReference: string | null
  readonly modelReasoningEffort: string | null
  readonly sessionDetailsVisible: boolean
  readonly workspaceOrderByProject: Readonly<Record<string, readonly string[]>>
  readonly advancedNavOpen: boolean
}

/**
 * Client-local UI preferences (Settings → General). None of these are sent to the
 * backend Config API. Server-owned Runtime Role and Policy preset choices are
 * loaded through `CORE-15` where they are needed.
 *
 * The old `defaultPermission` value may remain in existing localStorage records, but
 * it is ignored. New Task creation uses the selected server-owned Policy preset.
 * - `language` selects the client dictionary. Some screens are not translated yet.
 * - `enterBehavior` currently submits through the existing `AG-02` message flow.
 *   Queue and interrupt semantics require a backend contract and are future
 *   requirements.
 * - `workspaceBrowsePaths` stores a client-local starting point per
 *   Project/Workspace pair. It never changes the server-owned Workspace paths.
 * - `pinnedProjectIds` orders the rail only. Projects have no server-side pin field, so this is
 *   deliberately client-local rather than a mirror of backend state.
 * - `workspaceOrderByProject` orders the Workspace rows on a Project card. Workspaces have no
 *   ordinal on the server and no reorder Route, so this order is client-local: it does not follow
 *   the reader to another browser and no other client sees it. Ids that no longer exist are
 *   ignored, and Workspaces the order has not seen yet keep their server position at the end.
 * - `sessionDetailsVisible` reveals the Session header's identifiers and counts. They are
 *   diagnostic rather than part of the working loop, so they start collapsed and the choice
 *   persists once made.
 * - `advancedNavOpen` reveals the Control Center's Advanced sections. It persists because the shell
 *   unmounts on the way back to a Session, and a reader who opened Advanced to work in it should not
 *   have to reopen it on every return. A view inside Advanced always shows its section regardless,
 *   so a deep link never lands on a page whose own nav entry is hidden.
 * - `modelReference` and `modelReasoningEffort` are the composer's default for the *next* Task.
 *   They are a client-side preference, not Agent state: an existing Agent's model lives on the
 *   Agent and is changed through `AG-04`, so editing one never rewrites the other.
 */
const DEFAULT_PREFERENCES: LocalPreferences = {
  appearance: 'system',
  enterBehavior: 'send',
  language: 'en',
  backgroundOpacity: 5,
  activeProjectId: null,
  activeWorkspaceByProject: {},
  workspaceBrowsePaths: {},
  pinnedProjectIds: [],
  modelReference: null,
  modelReasoningEffort: null,
  sessionDetailsVisible: false,
  workspaceOrderByProject: {},
  advancedNavOpen: false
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
    const stored = parsed as Partial<LocalPreferences> & { readonly workspaceBrowsePath?: unknown; readonly capabilityLoadModes?: unknown }
    const { workspaceBrowsePath, capabilityLoadModes, ...supported } = stored
    void workspaceBrowsePath
    void capabilityLoadModes
    return { ...DEFAULT_PREFERENCES, ...supported }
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
