import { describe, expect, it } from 'vitest'
import { sessionTabIds, type SessionTab } from './SessionSidePanel.js'

describe('Session tab accessibility IDs', () => {
  it('pairs every tab with one stable panel ID', () => {
    const tabs: readonly SessionTab[] = ['chat', 'timeline', 'trace', 'context', 'agents', 'runs', 'calls']
    const ids = tabs.map(sessionTabIds)
    expect(new Set(ids.map(({ tabId }) => tabId)).size).toBe(tabs.length)
    expect(new Set(ids.map(({ panelId }) => panelId)).size).toBe(tabs.length)
    expect(ids[0]).toEqual({ tabId: 'session-tab-chat', panelId: 'session-tabpanel-chat' })
  })
})
