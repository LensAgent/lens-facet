import { describe, expect, it } from 'vitest'
import { CallUiStateStore } from './call-ui-state.js'

describe('CallUiStateStore', () => {
  it('keeps answer drafts and disclosure state by Call ID', () => {
    const store = new CallUiStateStore(2)
    store.setDraft('call-1', {
      promptKey: 'prompt-1',
      selectedValues: ['yes'],
      freeform: 'details',
      jsonAnswer: ''
    })
    store.setDisclosure('call-1', 'facts', true)

    expect(store.draft('call-1', 'prompt-1')).toMatchObject({ selectedValues: ['yes'], freeform: 'details' })
    expect(store.disclosure('call-1', 'facts')).toBe(true)
    expect(store.draft('call-1', 'prompt-2')).toMatchObject({ selectedValues: [], freeform: '' })
  })

  it('bounds retained Calls and clears terminal or answered Calls', () => {
    const store = new CallUiStateStore(2)
    store.draft('call-1', 'prompt')
    store.draft('call-2', 'prompt')
    store.draft('call-3', 'prompt')
    expect(store.size).toBe(2)
    expect(store.draft('call-1', 'prompt').selectedValues).toEqual([])
    expect(store.size).toBe(2)
    store.clear('call-1')
    expect(store.size).toBe(1)
  })
})
