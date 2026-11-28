import { describe, expect, it } from 'vitest'
import { readLocation, writeLocation } from './location.js'

const base = {
  surface: 'new' as const,
  projectId: null,
  workspaceId: null,
  taskId: null,
  sessionId: null,
  agentId: null,
  tab: 'chat' as const
}

describe('location', () => {
  it('addresses each surface', () => {
    expect(writeLocation(base)).toBe('/')
    for (const surface of ['compose', 'projects'] as const) {
      expect(readLocation(writeLocation({ ...base, projectId: 'p1', surface }))).toMatchObject({ projectId: 'p1', surface })
    }
    expect(writeLocation({ ...base, projectId: 'p1' })).toBe('/p/p1')
    expect(writeLocation({ ...base, surface: 'task', projectId: 'p1', taskId: 't1' })).toBe('/p/p1/t/t1')
    expect(writeLocation({ ...base, surface: 'task', projectId: 'p1', taskId: 't1', sessionId: 's1' }))
      .toBe('/p/p1/t/t1/s/s1')
    expect(writeLocation({ ...base, surface: 'runtime-calls', projectId: 'p1' })).toBe('/p/p1/runtime/calls')
    expect(writeLocation({ ...base, surface: 'settings-policy', projectId: 'p1' })).toBe('/p/p1/settings/policy')
    expect(writeLocation({ ...base, surface: 'diagnostics-logs', projectId: 'p1' })).toBe('/p/p1/diagnostics/logs')
  })

  it('round-trips every field', () => {
    const state = {
      surface: 'task' as const,
      projectId: 'project_1',
      workspaceId: 'workspace_9',
      taskId: 'task_2',
      sessionId: 'session_3',
      agentId: 'agent_4',
      tab: 'calls' as const
    }
    expect(readLocation(writeLocation(state))).toMatchObject(state)
  })

  it('carries the Workspace as a query parameter, not a path level', () => {
    // It is an execution-environment selector, not a navigation level
    // (session-hierarchy-requirements.md), so it must not appear as a path segment.
    const url = writeLocation({ ...base, projectId: 'p1', workspaceId: 'w1' })
    expect(url).toBe('/p/p1?w=w1')
    expect(url).not.toContain('/w/')
  })

  it('omits workbench detail that is not applicable', () => {
    // Agent and tab only mean something with a Session open.
    expect(writeLocation({ ...base, surface: 'task', projectId: 'p1', taskId: 't1', agentId: 'a1', tab: 'runs' }))
      .toBe('/p/p1/t/t1')
    // `chat` is the default tab and stays out of the URL.
    expect(writeLocation({ ...base, surface: 'task', projectId: 'p1', taskId: 't1', sessionId: 's1', tab: 'chat' }))
      .toBe('/p/p1/t/t1/s/s1')
  })

  it('falls back to the workbench for unknown paths instead of rendering blank', () => {
    expect(readLocation('/p/p1/nope/here').surface).toBe('new')
    expect(readLocation('/garbage').surface).toBe('new')
    expect(readLocation('/p/p1/nope/here').projectId).toBe('p1')
  })

  it('ignores an unknown tab rather than trusting the URL', () => {
    expect(readLocation('/p/p1/t/t1/s/s1?tab=timeline').tab).toBeUndefined()
    expect(readLocation('/p/p1/t/t1/s/s1?tab=calls').tab).toBe('calls')
  })

  it('encodes identifiers that need it', () => {
    const url = writeLocation({ ...base, surface: 'task', projectId: 'project:1/x', taskId: 't 1' })
    expect(url).toBe('/p/project%3A1%2Fx/t/t%201')
    expect(readLocation(url)).toMatchObject({ projectId: 'project:1/x', taskId: 't 1' })
  })

  it('reads a Task path without a Session as no Session selected', () => {
    expect(readLocation('/p/p1/t/t1')).toMatchObject({ surface: 'task', taskId: 't1', sessionId: null })
  })
})
