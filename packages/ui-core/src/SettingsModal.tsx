import type { LensApiClient } from '@lens/api-client'
import { Modal, Tabs } from '@mantine/core'
import { useMediaQuery } from '@mantine/hooks'
import { BookOpen, Cpu, Plug, ScrollText, SlidersHorizontal, Wrench } from 'lucide-react'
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
  const compact = useMediaQuery('(max-width: 35rem)', undefined, { getInitialValueInEffect: false })
  return (
    <Modal
      centered
      classNames={{ content: compact ? 'facet-modal facet-modal--compact' : 'facet-modal', body: 'facet-modal__body' }}
      closeButtonProps={{ 'aria-label': 'Close settings' }}
      fullScreen={compact}
      onClose={onClose}
      opened
      size="min(92vw, 80rem)"
      title="Settings"
    >
      <Tabs className={compact ? 'facet-settings-tabs facet-settings-tabs--compact' : 'facet-settings-tabs'} keepMounted={false} onChange={(value) => value !== null && setTab(value as SettingsTab)} orientation={compact ? 'horizontal' : 'vertical'} value={tab}>
          <Tabs.List className="facet-settings-nav" aria-label="Settings sections">
            {TABS.map((item) => {
              const Icon = item.icon
              return (
                <Tabs.Tab
                  key={item.id}
                  leftSection={<Icon size={16} />}
                  value={item.id}
                >
                  {item.label}
                </Tabs.Tab>
              )
            })}
          </Tabs.List>
          <Tabs.Panel className="facet-settings-content" value="general"><SettingsGeneral /></Tabs.Panel>
          <Tabs.Panel className="facet-settings-content" value="models"><SettingsModels client={client} /></Tabs.Panel>
          <Tabs.Panel className="facet-settings-content" value="tools"><SettingsTools client={client} /></Tabs.Panel>
          <Tabs.Panel className="facet-settings-content" value="integrations"><SettingsIntegrations client={client} /></Tabs.Panel>
          <Tabs.Panel className="facet-settings-content" value="apis"><ReferencePage /></Tabs.Panel>
          <Tabs.Panel className="facet-settings-content" value="logs"><LogsTabs /></Tabs.Panel>
      </Tabs>
    </Modal>
  )
}
