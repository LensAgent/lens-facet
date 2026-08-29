import { describe, expect, it } from 'vitest'
import { appNavigationReducer, initialAppNavigation } from './app-navigation.js'

describe('App navigation reducer', () => {
  it('keeps the same state object when the Workspace selection is unchanged', () => {
    const state = initialAppNavigation('project-1')
    expect(appNavigationReducer(state, { type: 'workspace', workspaceId: null })).toBe(state)
  })

  it('resets Project-scoped selections when the Project changes', () => {
    let state = initialAppNavigation('project-1')
    state = appNavigationReducer(state, { type: 'workspace', workspaceId: 'workspace-1' })
    state = appNavigationReducer(state, { type: 'task', taskId: 'task-1', sessionId: 'session-1' })
    state = appNavigationReducer(state, { type: 'project', projectId: 'project-2', resetNavigation: true })
    expect(state).toMatchObject({
      selectedProjectId: 'project-2',
      selectedWorkspaceId: null,
      selectedTaskId: null,
      selectedSessionId: null,
      selectedAgentId: null,
      sessionTab: 'chat',
      view: 'new'
    })
  })

  it('opens a Session and keeps the selected Workspace', () => {
    let state = initialAppNavigation('project-1')
    state = appNavigationReducer(state, { type: 'workspace', workspaceId: 'workspace-1' })
    state = appNavigationReducer(state, { type: 'task', taskId: 'task-1', sessionId: 'session-1' })
    expect(state).toMatchObject({
      selectedWorkspaceId: 'workspace-1',
      selectedTaskId: 'task-1',
      selectedSessionId: 'session-1',
      view: 'task'
    })
  })
})
