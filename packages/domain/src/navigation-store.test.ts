import { describe, expect, it } from 'vitest'
import { createNavigationStore, SESSION_TABS, surfaceGroup } from './navigation-store.js'

describe('navigation store', () => {
  it('clears selections below a Project when the Project changes', () => {
    const store = createNavigationStore()
    store.getState().openTask('p1', 't1', 's1')
    store.getState().selectAgent('a1')
    store.getState().setTab('calls')
    expect(store.getState().selectProject('p2')).toBe(true)
    const state = store.getState()
    // A Task id from another Project would 404 on read, so it must not survive.
    expect({ task: state.taskId, session: state.sessionId, agent: state.agentId, tab: state.tab })
      .toEqual({ task: null, session: null, agent: null, tab: 'chat' })
    expect(state.projectId).toBe('p2')
  })

  it('reports whether the Project actually changed', () => {
    const store = createNavigationStore()
    expect(store.getState().selectProject('p1')).toBe(true)
    expect(store.getState().selectProject('p1')).toBe(false)
    // Callers use the return value to decide about cache eviction and SSE reconnection.
    expect(store.getState().openTask('p1', 't1')).toBe(false)
    expect(store.getState().openTask('p2', 't2')).toBe(true)
  })

  it('keeps Task selection when picking another Workspace in the same Project', () => {
    const store = createNavigationStore()
    store.getState().openTask('p1', 't1', 's1')
    expect(store.getState().selectWorkspace('p1', 'w2')).toBe(false)
    expect(store.getState().taskId).toBe('t1')
    expect(store.getState().sessionId).toBe('s1')
    expect(store.getState().workspaceId).toBe('w2')
  })

  it('resets the workbench when a Workspace click also switches Project', () => {
    const store = createNavigationStore()
    store.getState().openTask('p1', 't1', 's1')
    // This is the case the two previous near-duplicate functions disagreed about: the
    // switch has to use the clicked Project, not the previous render's value.
    expect(store.getState().selectWorkspace('p2', 'w9')).toBe(true)
    expect(store.getState()).toMatchObject({ projectId: 'p2', workspaceId: 'w9', taskId: null, sessionId: null, surface: 'new' })
  })

  it('groups surfaces for shell decisions', () => {
    expect(surfaceGroup('new')).toBe('workbench')
    expect(surfaceGroup('task')).toBe('workbench')
    expect(surfaceGroup('runtime-calls')).toBe('runtime')
    expect(surfaceGroup('settings-policy')).toBe('settings')
    expect(surfaceGroup('diagnostics-logs')).toBe('diagnostics')
  })

  it('exposes exactly the six tabs the contract fixes', () => {
    expect([...SESSION_TABS]).toEqual(['chat', 'trace', 'context', 'agents', 'runs', 'calls'])
  })

  it('closes the mobile sidebar on any navigation', () => {
    const store = createNavigationStore()
    store.getState().setSidebarOpen(true)
    store.getState().go('settings-general')
    expect(store.getState().sidebarOpen).toBe(false)
    store.getState().setSidebarOpen(true)
    store.getState().openTask('p1', 't1')
    expect(store.getState().sidebarOpen).toBe(false)
  })
})
