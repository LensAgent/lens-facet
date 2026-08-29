import type { PolicyPresetOption } from '@lens/contracts-types'
import { Button, Loader, Menu, NativeSelect, SegmentedControl, Tooltip } from '@mantine/core'
import { Check, ChevronDown, ShieldCheck } from 'lucide-react'
import type { ReactNode } from 'react'
import { POLICY_MODE_DESCRIPTIONS, resolvePolicyModes } from './policy-mode.js'

export function PolicyModeControl({
  presets,
  value,
  disabled,
  pending = false,
  onChange
}: {
  readonly presets: readonly PolicyPresetOption[]
  readonly value: string | null
  readonly disabled: boolean
  readonly pending?: boolean
  readonly onChange: (policyPreset: string) => void
}) {
  const resolution = resolvePolicyModes(presets, value)
  const quickOptions: Array<{ readonly value: string; readonly label: ReactNode }> = []
  if (resolution.planPreset !== null) {
    quickOptions.push({
      value: resolution.planPreset,
      label: <Tooltip label={POLICY_MODE_DESCRIPTIONS.plan}><span>Plan</span></Tooltip>
    })
  }
  if (resolution.executePreset !== null) {
    quickOptions.push({
      value: resolution.executePreset,
      label: <Tooltip label={POLICY_MODE_DESCRIPTIONS.execute}><span>Execute</span></Tooltip>
    })
  }

  if (quickOptions.length === 0) {
    return (
      <NativeSelect
        aria-label="Mode"
        className="policy-mode-control__fallback"
        disabled={disabled || presets.length === 0}
        leftSection={pending ? <Loader size={13} /> : <ShieldCheck size={14} />}
        value={value ?? ''}
        onChange={(event) => {
          if (event.target.value.length > 0) onChange(event.target.value)
        }}
      >
        {presets.length === 0 && <option value="">No modes available</option>}
        {presets.map((preset) => <option key={preset.name} value={preset.name}>{preset.name}</option>)}
      </NativeSelect>
    )
  }

  const customSelected = resolution.currentMode === 'custom'
  return (
    <div aria-busy={pending} className="policy-mode-control">
      <SegmentedControl
        aria-label="Mode"
        className="policy-mode-control__quick"
        data={quickOptions}
        disabled={disabled}
        onChange={onChange}
        value={customSelected || value === null ? '' : value}
      />
      {resolution.customPresets.length > 0 && (
        <Menu position="top-start" shadow="md" withinPortal>
          <Menu.Target>
            <Button
              aria-label="More modes"
              className="policy-mode-control__more"
              disabled={disabled}
              leftSection={pending ? <Loader size={13} /> : <ShieldCheck size={14} />}
              rightSection={<ChevronDown size={13} />}
              size="compact-sm"
              variant={customSelected ? 'filled' : 'default'}
            >
              {customSelected ? value : 'More'}
            </Button>
          </Menu.Target>
          <Menu.Dropdown>
            {resolution.customPresets.map((preset) => (
              <Menu.Item
                disabled={preset === value}
                key={preset}
                leftSection={preset === value ? <Check size={14} /> : undefined}
                onClick={() => onChange(preset)}
              >
                {preset}
              </Menu.Item>
            ))}
          </Menu.Dropdown>
        </Menu>
      )}
    </div>
  )
}
