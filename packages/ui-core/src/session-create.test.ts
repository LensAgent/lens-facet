import { describe, expect, it, vi } from 'vitest'
import { createSessionAttempt, DEFAULT_SESSION_TITLE, SessionRecoveryStore, sessionCreateBody, sessionRecoveryStore } from './session-create.js'

describe('Session creation request', () => {
  it('uses a Session title distinct from the prompt-derived Task title', () => {
    expect(DEFAULT_SESSION_TITLE).toBe('Session 1')
  })

  it('sends the opening user message atomically through SES-02', () => {
    expect(sessionCreateBody({
      title: 'Inspect the repository',
      initialMessage: 'Inspect the repository and report risks.',
      workspaceId: 'workspace-1',
      modelReference: 'openai/gpt-5',
      policyPreset: 'default'
    })).toEqual({
      title: 'Inspect the repository',
      initial_message: 'Inspect the repository and report risks.',
      model_reference: 'openai/gpt-5',
      policy_preset: 'default',
      workspace_id: 'workspace-1'
    })
  })

  it('omits unset optional configuration', () => {
    expect(sessionCreateBody({
      title: 'Task',
      initialMessage: 'Task',
      workspaceId: 'workspace-1',
      modelReference: null,
      policyPreset: null
    })).toEqual({ title: 'Task', initial_message: 'Task', workspace_id: 'workspace-1' })
  })

  it('retains one stable request key and body for a partial-creation retry', () => {
    const attempt = createSessionAttempt({
      title: 'Task',
      initialMessage: 'Task',
      workspaceId: 'workspace-1',
      modelReference: null,
      policyPreset: null
    }, () => 'fixed-key')
    sessionRecoveryStore.set({ projectId: 'project-1', taskId: 'task-1', ...attempt })

    expect(sessionRecoveryStore.get('task-1')).toEqual({
      projectId: 'project-1',
      taskId: 'task-1',
      body: { title: 'Task', initial_message: 'Task', workspace_id: 'workspace-1' },
      idempotencyKey: 'session:fixed-key'
    })
    sessionRecoveryStore.clear('task-1')
    expect(sessionRecoveryStore.get('task-1')).toBeNull()
  })

  it('restores the exact Session request from tab storage', () => {
    const values = new Map<string, string>()
    vi.stubGlobal('sessionStorage', {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
      removeItem: (key: string) => values.delete(key)
    })
    const recovery = {
      projectId: 'project-2',
      taskId: 'task-2',
      idempotencyKey: 'session:request-2',
      body: { title: 'Title', initial_message: 'Hello', workspace_id: 'workspace-2' }
    }
    new SessionRecoveryStore().set(recovery)

    expect(new SessionRecoveryStore().get('task-2')).toEqual(recovery)
  })
})
