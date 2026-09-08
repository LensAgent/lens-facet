import { describe, expect, it } from 'vitest'
import { getPreferences, setPreferences } from './local-preferences.js'

/**
 * The Session header's identifiers and counts answer "which object is this", which is a question for
 * diagnosis rather than for every glance at a conversation. They start collapsed, and the choice
 * persists once made so the header does not argue with the reader on every visit.
 */
describe('session header details', () => {
  it('starts collapsed', () => {
    expect(getPreferences().sessionDetailsVisible).toBe(false)
  })

  it('keeps the reader\'s choice', () => {
    setPreferences({ sessionDetailsVisible: true })
    expect(getPreferences().sessionDetailsVisible).toBe(true)
    setPreferences({ sessionDetailsVisible: false })
    expect(getPreferences().sessionDetailsVisible).toBe(false)
  })

  it('leaves the model preference untouched when toggled', () => {
    setPreferences({ modelReference: 'porkey/example' })
    setPreferences({ sessionDetailsVisible: true })
    expect(getPreferences().modelReference, 'a patch must not reset unrelated preferences').toBe('porkey/example')
    setPreferences({ modelReference: null, sessionDetailsVisible: false })
  })
})
