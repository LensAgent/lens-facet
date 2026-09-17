import { describe, expect, it } from 'vitest'
import { NEW_SESSION_TITLE, deriveTitleFromPrompt, isDefaultSessionTitle, sessionTitleOnFirstMessage } from './session-title.js'

/**
 * A Session created from the rail has nothing to be named after yet, so it is called "New session" and
 * renamed once the first message gives it a subject. The rule is keyed on the current title, not on a
 * message count, and the two things that must never happen are overwriting a title the reader chose and
 * renaming again on the second message.
 */
describe('session title on the first message', () => {
  it('names a placeholder Session after the message', () => {
    expect(sessionTitleOnFirstMessage(NEW_SESSION_TITLE, 'check the packer template'))
      .toBe('check the packer template')
  })

  it('names the numbered repeats too', () => {
    // `dedupeName` produces these, so they are just as unclaimed as the first.
    for (const current of ['New session (2)', 'New session (10)']) {
      expect(sessionTitleOnFirstMessage(current, 'hello'), current).toBe('hello')
    }
  })

  it('leaves a title the reader chose', () => {
    expect(sessionTitleOnFirstMessage('Xcode audit', 'hello')).toBeNull()
    expect(sessionTitleOnFirstMessage('New sessions', 'hello')).toBeNull()
    expect(sessionTitleOnFirstMessage('new session', 'hello')).toBeNull()
    expect(sessionTitleOnFirstMessage('New session x', 'hello')).toBeNull()
  })

  it('does nothing on the messages after the first', () => {
    // The rename replaced the placeholder, so the second message finds a real title and leaves it. This
    // is the whole reason the rule reads the title instead of counting messages.
    const first = sessionTitleOnFirstMessage(NEW_SESSION_TITLE, 'first thing')
    expect(first).toBe('first thing')
    expect(sessionTitleOnFirstMessage(first ?? '', 'second thing')).toBeNull()
  })

  it('leaves the placeholder when the message would not name anything', () => {
    for (const prompt of ['', '   ', '\n\t ']) {
      expect(sessionTitleOnFirstMessage(NEW_SESSION_TITLE, prompt), JSON.stringify(prompt)).toBeNull()
    }
  })
})

describe('title from a prompt', () => {
  it('collapses whitespace so a pasted block becomes one line', () => {
    expect(deriveTitleFromPrompt('check\n\n  the   template\n', 'x')).toBe('check the template')
  })

  it('bounds the length and marks the cut', () => {
    const title = deriveTitleFromPrompt('a'.repeat(200), 'x')
    expect(title).toHaveLength(80)
    expect(title.endsWith('…')).toBe(true)
  })

  it('keeps a title that is exactly at the limit whole', () => {
    expect(deriveTitleFromPrompt('a'.repeat(80), 'x')).toBe('a'.repeat(80))
  })

  it('falls back only when there is nothing to use', () => {
    expect(deriveTitleFromPrompt('   ', 'New task')).toBe('New task')
  })
})

describe('default title', () => {
  it('recognises what the system named and nothing else', () => {
    expect(isDefaultSessionTitle('New session')).toBe(true)
    expect(isDefaultSessionTitle('  New session (3)  ')).toBe(true)
    expect(isDefaultSessionTitle('New session (3) extra')).toBe(false)
    expect(isDefaultSessionTitle('')).toBe(false)
  })
})
