import { describe, expect, it } from 'vitest'
import { shouldSubmitOnEnter } from './local-preferences.js'
import { consumesSlashKey, filterTopCommands, slashMenuBlocksSubmit } from './slash-command.js'

describe('Composer Enter handling', () => {
  const enter = { key: 'Enter', shiftKey: false, metaKey: false, ctrlKey: false }

  it('does not submit while an IME composition is active', () => {
    expect(shouldSubmitOnEnter({ ...enter, isComposing: true }, 'send')).toBe(false)
    expect(shouldSubmitOnEnter({ ...enter, keyCode: 229 }, 'send')).toBe(false)
  })

  it('keeps the configured Enter behavior outside composition', () => {
    expect(shouldSubmitOnEnter(enter, 'send')).toBe(true)
    expect(shouldSubmitOnEnter({ ...enter, shiftKey: true }, 'send')).toBe(false)
    expect(shouldSubmitOnEnter({ ...enter, metaKey: true }, 'newline')).toBe(true)
  })
})

describe('Slash menu Enter handling', () => {
  it('puts an exact command before a longer command with the same prefix', () => {
    const commands = [
      { id: 'model', label: '/model', description: 'Model' },
      { id: 'mode', label: '/mode', description: 'Mode' }
    ]
    expect(filterTopCommands(commands, 'mode').map((command) => command.id)).toEqual(['mode', 'model'])
  })

  it('lets zero-match and IME Enter events reach the composer', () => {
    expect(consumesSlashKey('top', 'Enter', 0, false)).toBe(false)
    expect(consumesSlashKey('top', 'Enter', 1, true)).toBe(false)
    expect(consumesSlashKey('top', 'Enter', 1, false, 229)).toBe(false)
    expect(slashMenuBlocksSubmit(true, 0)).toBe(false)
  })

  it('consumes Enter and blocks submission when a command can be selected', () => {
    expect(consumesSlashKey('top', 'Enter', 1, false)).toBe(true)
    expect(slashMenuBlocksSubmit(true, 1)).toBe(true)
  })
})
