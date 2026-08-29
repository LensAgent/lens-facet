import { describe, expect, it } from 'vitest'
import { agentPolicyPatchBody, policyModeItems, resolvePolicyModes } from './policy-mode.js'

const presets = (...names: readonly string[]) => names.map((name) => ({ name }))

describe('Policy mode mapping', () => {
  it('prefers explicit Plan and Execute names over compatibility aliases', () => {
    expect(resolvePolicyModes(presets('Read', 'Plan', 'Write', 'Execute', 'Review'), 'Plan')).toEqual({
      planPreset: 'Plan',
      executePreset: 'Execute',
      currentMode: 'plan',
      customPresets: ['Read', 'Write', 'Review']
    })
  })

  it('maps the current Read and Write presets to Plan and Execute', () => {
    expect(resolvePolicyModes(presets('Read', 'Write'), 'Write')).toEqual({
      planPreset: 'Read',
      executePreset: 'Write',
      currentMode: 'execute',
      customPresets: []
    })
    expect(policyModeItems(presets('Read', 'Write'))).toEqual([
      { id: 'Read', label: 'Plan', description: 'Read and plan without file writes or terminal execution' },
      { id: 'Write', label: 'Execute', description: 'Allow configured workspace and external actions' }
    ])
  })

  it('keeps custom and stale current presets visible without claiming a quick mode', () => {
    expect(resolvePolicyModes(presets('Audit'), 'Legacy')).toEqual({
      planPreset: null,
      executePreset: null,
      currentMode: 'custom',
      customPresets: ['Legacy', 'Audit']
    })
    expect(policyModeItems(presets('Audit'))).toEqual([
      { id: 'Audit', label: 'Audit', description: 'Custom policy preset' }
    ])
  })

  it('matches aliases case-insensitively and preserves the server name', () => {
    expect(resolvePolicyModes(presets('read', 'WRITE'), 'read')).toMatchObject({
      planPreset: 'read',
      executePreset: 'WRITE',
      currentMode: 'plan'
    })
  })
})

describe('Agent policy update', () => {
  it('sends only revision CAS and the raw policy preset to CORE-25', () => {
    expect(agentPolicyPatchBody(7, 'Write')).toEqual({
      expected_revision: 7,
      policy_preset: 'Write'
    })
  })
})
