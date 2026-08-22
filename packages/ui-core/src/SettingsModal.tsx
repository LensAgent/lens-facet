import type { LensApiClient } from '@lens/api-client'
import { BookOpen, Cpu, Plug, ScrollText, SlidersHorizontal, Wrench, X } from 'lucide-react'
import { useState } from 'react'
import { LogsTabs } from './LogsTabs.js'
import { ReferencePage } from './ReferencePage.js'
import { SettingsGeneral } from './SettingsGeneral.js'
import { SettingsIntegrations } from './SettingsIntegrations.js'
import { SettingsModels } from './SettingsModels.js'
import { SettingsTools } from './SettingsTools.js'

export type SettingsTab = 'general' | 'models' | 'tools' | 'integrations' | 'apis' | 'logs'

const TABS: ReadonlyArray<{ readonly id: SettingsTab; readonly label: string; readonly icon: typeof SlidersHorizontal }> = [
  { id: 'general', label: 'General', icon: SlidersHorizontal },
  { id: 'models', label: 'Models', icon: Cpu },
  { id: 'tools', label: 'Tools', icon: Wrench },
  { id: 'integrations', label: 'Integrations', icon: Plug },
  { id: 'apis', label: 'APIs', icon: BookOpen },
  { id: 'logs', label: 'Logs', icon: ScrollText }
]

/**
 * Settings — the single place for all secondary navigation (Phase 4, consolidated
 * 2026-08-17 per user request: "add all the navigation to inside of settings", then
 * "move Context and Agents in too"). Context/Agents moved back out on 2026-08-18
 * per a follow-up request — they now live next to the Chat itself
 * (`SessionSidePanel.tsx`, rendered from `App.tsx`'s `SessionOverview`), since they
 * are scoped to whichever Task/Agent is currently open, not really a "settings"
 * concern. The main sidebar still only has Task navigation (New Task, Task
 * list, plus the workspace indicator added 2026-08-22); the rest lives here:
 * - General: client-local preferences only (see `local-preferences.ts`); Agent
 *   preset controls follow the backend collaboration contract when available.
 * - Models: `CFG-01/02/03` read-modify-write with CAS, editing the targeted
 *   provider's environment-variable reference and the per-Role `model`/
 *   `modelReasoningEffort`/`policyPreset`/`capabilities`/`contextStrategy`/
 *   `providerRouting` template applied to newly created Agents (see
 *   `SettingsModels.tsx`).
 * - Tools (formerly "Plugins"): read-only Capability catalog (`CAP-01`), no global
 *   toggle write. See `SettingsTools.tsx`.
 * - Integrations: `mcpServers`/`lspServers` config add/edit/remove (2026-08-21, added
 *   alongside the backend's real MCP client + LSP capability), same CAS flow as
 *   Models. See `SettingsIntegrations.tsx`.
 * - APIs: the Route reference (`ReferencePage.tsx`).
 * - Logs: the request/event log (`LogsTabs.tsx`), moved here from its own modal.
 *
 * Agent presets can be added here when their read/write and revision contract is
 * available. Agent/Subagent runtime management belongs to the selected Session
 * tabs; this modal remains the home for global configuration and diagnostics.
 */
export function SettingsModal({
  client,
  initialTab,
  onClose
}: {
  readonly client: LensApiClient
  readonly initialTab?: SettingsTab
  readonly onClose: () => void
}) {
  const [tab, setTab] = useState<SettingsTab>(initialTab ?? 'general')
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
            {tab === 'tools' && <SettingsTools client={client} />}
            {tab === 'integrations' && <SettingsIntegrations client={client} />}
            {tab === 'apis' && <ReferencePage />}
            {tab === 'logs' && <LogsTabs />}
          </div>
        </div>
      </div>
    </div>
  )
}
