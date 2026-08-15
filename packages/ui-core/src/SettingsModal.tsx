import type { LensApiClient } from '@lens/api-client'
import { Blocks, Cpu, SlidersHorizontal, X } from 'lucide-react'
import { useState } from 'react'
import { SettingsGeneral } from './SettingsGeneral.js'
import { SettingsModels } from './SettingsModels.js'
import { SettingsPlugins } from './SettingsPlugins.js'

type SettingsTab = 'general' | 'models' | 'plugins'

const TABS: ReadonlyArray<{ readonly id: SettingsTab; readonly label: string; readonly icon: typeof SlidersHorizontal }> = [
  { id: 'general', label: 'General', icon: SlidersHorizontal },
  { id: 'models', label: 'Models', icon: Cpu },
  { id: 'plugins', label: 'Plugins', icon: Blocks }
]

/**
 * Settings modal (Phase 4). Per `docs/design/webui-chat-redesign-plan.md`:
 * - General: client-local preferences only (see `local-preferences.ts`); no Agent
 *   preset control (v1 skip).
 * - Models: `CFG-01/02/03` read-modify-write with CAS, editing only the targeted
 *   provider's environment-variable reference (see `SettingsModels.tsx` for why —
 *   the real Config schema cannot store a literal secret).
 * - Plugins: read-only Capability catalog (`CAP-01`), no global toggle write.
 *
 * "Agent presets" from the mockup is intentionally not a tab (v1 skip, see design doc §2).
 */
export function SettingsModal({ client, onClose }: { readonly client: LensApiClient; readonly onClose: () => void }) {
  const [tab, setTab] = useState<SettingsTab>('general')
  return (
    <div className="settings-overlay" role="presentation" onClick={onClose}>
      <div className="settings-modal" role="dialog" aria-modal="true" aria-label="Settings" onClick={(event) => event.stopPropagation()}>
        <header className="settings-modal__header">
          <h2>Settings</h2>
          <button className="icon-button" type="button" aria-label="Close settings" title="Close settings" onClick={onClose}>
            <X size={17} />
          </button>
        </header>
        <div className="settings-modal__body">
          <nav className="settings-nav" aria-label="Settings sections">
            {TABS.map((item) => {
              const Icon = item.icon
              return (
                <button
                  key={item.id}
                  type="button"
                  className={tab === item.id ? 'settings-nav__item is-active' : 'settings-nav__item'}
                  onClick={() => setTab(item.id)}
                >
                  <Icon size={16} />
                  <span>{item.label}</span>
                </button>
              )
            })}
          </nav>
          <div className="settings-content">
            {tab === 'general' && <SettingsGeneral />}
            {tab === 'models' && <SettingsModels client={client} />}
            {tab === 'plugins' && <SettingsPlugins client={client} />}
          </div>
        </div>
      </div>
    </div>
  )
}
