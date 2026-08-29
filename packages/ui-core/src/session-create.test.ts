import { describe, expect, it } from 'vitest'
import { sessionCreateBody } from './session-create.js'

describe('Session creation request', () => {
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
})
