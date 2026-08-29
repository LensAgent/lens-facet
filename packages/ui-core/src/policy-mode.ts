import type { PolicyPresetOption, Revision } from '@lens/contracts-types'

export type PolicyModeId = 'plan' | 'execute'

export interface PolicyModeResolution {
  readonly planPreset: string | null
  readonly executePreset: string | null
  readonly currentMode: PolicyModeId | 'custom' | null
  readonly customPresets: readonly string[]
}

export interface PolicyModeItem {
  readonly id: string
  readonly label: string
  readonly description?: string
}

const PLAN_ALIASES = ['Plan', 'Read'] as const
const EXECUTE_ALIASES = ['Execute', 'Write'] as const

export const POLICY_MODE_DESCRIPTIONS: Readonly<Record<PolicyModeId, string>> = {
  plan: 'Read and plan without file writes or terminal execution',
  execute: 'Allow configured workspace and external actions'
}

export function resolvePolicyModes(
  presets: readonly Pick<PolicyPresetOption, 'name'>[],
  currentPreset: string | null
): PolicyModeResolution {
  const names = presets.map((preset) => preset.name)
  const planPreset = findAlias(names, PLAN_ALIASES)
  const executePreset = findAlias(names, EXECUTE_ALIASES)
  const quickPresets = new Set([planPreset, executePreset].filter((name): name is string => name !== null))
  const customPresets = names.filter((name) => !quickPresets.has(name))
  if (currentPreset !== null && !names.includes(currentPreset)) customPresets.unshift(currentPreset)

  return {
    planPreset,
    executePreset,
    currentMode: currentPreset === null
      ? null
      : currentPreset === planPreset
        ? 'plan'
        : currentPreset === executePreset
          ? 'execute'
          : 'custom',
    customPresets
  }
}

export function policyModeItems(
  presets: readonly Pick<PolicyPresetOption, 'name'>[]
): readonly PolicyModeItem[] {
  const resolution = resolvePolicyModes(presets, null)
  return presets.map((preset) => {
    if (preset.name === resolution.planPreset) {
      return { id: preset.name, label: 'Plan', description: POLICY_MODE_DESCRIPTIONS.plan }
    }
    if (preset.name === resolution.executePreset) {
      return { id: preset.name, label: 'Execute', description: POLICY_MODE_DESCRIPTIONS.execute }
    }
    return { id: preset.name, label: preset.name, description: 'Custom policy preset' }
  })
}

export function agentPolicyPatchBody(expectedRevision: Revision, policyPreset: string) {
  return { expected_revision: expectedRevision, policy_preset: policyPreset } as const
}

function findAlias(names: readonly string[], aliases: readonly string[]): string | null {
  for (const alias of aliases) {
    const match = names.find((name) => name.toLocaleLowerCase() === alias.toLocaleLowerCase())
    if (match !== undefined) return match
  }
  return null
}
