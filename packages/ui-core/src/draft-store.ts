/**
 * In-memory composer-draft persistence, keyed by whatever scope makes sense to the
 * caller (an `agentId` for `ChatView.tsx`, a fixed constant for `SessionComposer.tsx`
 * since there is only ever one "new session" composer mounted at a time).
 *
 * 2026-08-21: added because switching Tasks/Agents unmounts `ChatView` entirely
 * (it renders with `key={activeAgentId}` in `App.tsx` so React tears down and
 * recreates it on every switch) — without this, an in-progress draft is silently
 * lost the moment you look at a different Task, which defeats the point of treating
 * Tasks as independently-running parallel tabs you can freely switch between.
 *
 * Deliberately in-memory only (not `localStorage`, unlike `local-preferences.ts`) —
 * a draft is transient scratch state for the current browser session, not a
 * durable preference; it should not survive a hard reload or be replayed into a
 * completely fresh session days later.
 */
const drafts = new Map<string, string>()

export function getDraft(key: string): string {
  return drafts.get(key) ?? ''
}

export function setDraft(key: string, value: string): void {
  if (value.length === 0) {
    drafts.delete(key)
    return
  }
  drafts.set(key, value)
}

/** Fixed key for `SessionComposer.tsx` — only one "new session" composer exists at a time. */
export const NEW_SESSION_DRAFT_KEY = '__new_session__'
export const NEW_SESSION_INSTRUCTIONS_DRAFT_KEY = '__new_session_instructions__'
