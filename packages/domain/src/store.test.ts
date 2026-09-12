import { describe, expect, it } from 'vitest'
import { connectionStore } from './store.js'

describe('bounded diagnostics store', () => {
  it('keeps only the newest 100 request logs and updates pending entries in place', () => {
    connectionStore.getState().clearLogs()
    for (let index = 0; index < 105; index += 1) {
      connectionStore.getState().recordRequest({
        id: String(index),
        startedAt: '2026-08-13T00:00:00Z',
        method: 'GET',
        path: '/health/live',
        routeId: 'H-01',
        request: null,
        status: null,
        durationMs: null,
        response: null,
        error: null,
        correlationId: null,
        state: 'pending'
      })
    }
    expect(connectionStore.getState().requestLogs).toHaveLength(100)
    expect(connectionStore.getState().requestLogs[0]?.id).toBe('104')
    connectionStore.getState().recordRequest({
      ...connectionStore.getState().requestLogs[0]!,
      status: 200,
      durationMs: 2,
      state: 'success'
    })
    expect(connectionStore.getState().requestLogs).toHaveLength(100)
    expect(connectionStore.getState().requestLogs[0]?.state).toBe('success')
  })
})
