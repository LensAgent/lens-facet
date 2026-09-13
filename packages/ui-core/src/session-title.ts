/**
 * Session titles. One place, because three surfaces choose them: the composer names a new Task and its
 * first Session from the prompt, the rail's `+` creates a Session before there is anything to name it
 * after, and the Chat renames that Session once the first message gives it a subject.
 */

/** The title a Session gets before it has any content to be named after. */
export const NEW_SESSION_TITLE = 'New session'

/** `SES-02`/`SES-04` bound `title` at 256 characters; this is a rail-readable length, well inside it. */
const TITLE_LIMIT = 80

/** A title from the text of a message: whitespace collapsed, trimmed, and bounded. */
export function deriveTitleFromPrompt(prompt: string, fallback: string): string {
  const collapsed = prompt.replace(/\s+/gu, ' ').trim()
  if (collapsed.length === 0) return fallback
  return collapsed.length > TITLE_LIMIT ? `${collapsed.slice(0, TITLE_LIMIT - 1)}…` : collapsed
}

/**
 * Whether a title was chosen by the system rather than by the reader. `New session` and the numbered
 * repeats `dedupeName` produces are the only titles nothing has claimed, which is what makes them safe to
 * replace.
 */
export function isDefaultSessionTitle(title: string): boolean {
  return new RegExp(`^${NEW_SESSION_TITLE}(?: \\(\\d+\\))?$`, 'u').test(title.trim())
}

/**
 * The title a Session should take when a message is sent to it, or `null` to leave it alone.
 *
 * Keyed on the current title rather than on a message count, which is what makes it idempotent: the first
 * message replaces the placeholder, and every message after it finds a title that is no longer a
 * placeholder and leaves it. A title the reader typed is never overwritten, including one they typed that
 * happens to be long or empty-looking.
 */
export function sessionTitleOnFirstMessage(current: string, prompt: string): string | null {
  if (!isDefaultSessionTitle(current)) return null
  const derived = deriveTitleFromPrompt(prompt, '')
  return derived.length === 0 || derived === current.trim() ? null : derived
}
