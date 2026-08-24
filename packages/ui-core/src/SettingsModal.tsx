import type { LensApiClient } from '@lens/api-client'
import { Modal } from '@mantine/core'
import { useMediaQuery } from '@mantine/hooks'
import { BookOpen, ChevronDown, Cpu, FileCog, Plug, ScrollText, SlidersHorizontal, UserRound, Wrench } from 'lucide-react'
import { useState } from 'react'
import { LogsTabs } from './LogsTabs.js'
import { ReferencePage } from './ReferencePage.js'
import { SettingsAgents } from './SettingsAgents.js'
import { SettingsGeneral } from './SettingsGeneral.js'
import { SettingsIntegrations } from './SettingsIntegrations.js'
import { SettingsModels } from './SettingsModels.js'
import { SettingsTools } from './SettingsTools.js'

export type SettingsTab = 'general' | 'agents' | 'models' | 'tools' | 'integrations' | 'apis' | 'logs'
type SettingsGroupId = 'workspace' | 'runtime' | 'diagnostics'

const GROUPS: ReadonlyArray<{
  readonly id: SettingsGroupId
  readonly label: string
  readonly icon: typeof SlidersHorizontal
  readonly items: ReadonlyArray<{ readonly id: SettingsTab; readonly label: string; readonly icon: typeof SlidersHorizontal }>
}> = [
  { id: 'workspace', label: 'Workspace', icon: FileCog, items: [{ id: 'general', label: 'General', icon: SlidersHorizontal }] },
  {
    id: 'runtime', label: 'Runtime', icon: Cpu, items: [
      { id: 'agents', label: 'Agent Profiles', icon: UserRound },
      { id: 'models', label: 'Models', icon: Cpu },
      { id: 'tools', label: 'Tools', icon: Wrench },
      { id: 'integrations', label: 'Integrations', icon: Plug }
    ]
  },
  { id: 'diagnostics', label: 'Diagnostics', icon: BookOpen, items: [{ id: 'apis', label: 'APIs', icon: BookOpen }, { id: 'logs', label: 'Logs', icon: ScrollText }] }
]

function groupForTab(tab: SettingsTab): SettingsGroupId {
  return GROUPS.find((group) => group.items.some((item) => item.id === tab))?.id ?? 'workspace'
}

export function SettingsModal({ client, initialTab, onClose }: { readonly client: LensApiClient; readonly initialTab?: SettingsTab; readonly onClose: () => void }) {
  const [tab, setTab] = useState<SettingsTab>(initialTab ?? 'general')
  const [expanded, setExpanded] = useState<Record<SettingsGroupId, boolean>>(() => ({ workspace: true, runtime: true, diagnostics: groupForTab(initialTab ?? 'general') === 'diagnostics' }))
  const compact = useMediaQuery('(max-width: 35rem)', undefined, { getInitialValueInEffect: false })
  const selectTab = (next: SettingsTab): void => {
    setTab(next)
    setExpanded((current) => ({ ...current, [groupForTab(next)]: true }))
  }
  return (
    <Modal centered classNames={{ content: compact ? 'facet-modal facet-modal--compact' : 'facet-modal', body: 'facet-modal__body' }} closeButtonProps={{ 'aria-label': 'Close settings' }} fullScreen={compact} onClose={onClose} opened size="min(92vw, 80rem)" title="Settings">
      <div className={compact ? 'facet-settings-tabs facet-settings-tabs--compact' : 'facet-settings-tabs'}>
        <nav className="facet-settings-nav" aria-label="Settings sections">
          {GROUPS.map((group) => {
            const GroupIcon = group.icon
            const isExpanded = expanded[group.id]
            return (
              <section className="facet-settings-nav__group" key={group.id}>
                <button className="facet-settings-nav__group-toggle" type="button" aria-expanded={isExpanded} onClick={() => setExpanded((current) => ({ ...current, [group.id]: !isExpanded }))}>
                  <span><GroupIcon size={15} /><strong>{group.label}</strong></span><ChevronDown className={isExpanded ? 'is-open' : undefined} size={14} />
                </button>
                {isExpanded && <div className="facet-settings-nav__items">{group.items.map((item) => { const Icon = item.icon; return <button className={tab === item.id ? 'facet-settings-nav__item is-active' : 'facet-settings-nav__item'} key={item.id} type="button" aria-current={tab === item.id ? 'page' : undefined} onClick={() => selectTab(item.id)}><Icon size={15} />{item.label}</button> })}</div>}
              </section>
            )
          })}
        </nav>
        <main className="facet-settings-content">
          {tab === 'general' && <SettingsGeneral />}
          {tab === 'agents' && <SettingsAgents client={client} />}
          {tab === 'models' && <SettingsModels client={client} />}
          {tab === 'tools' && <SettingsTools client={client} />}
          {tab === 'integrations' && <SettingsIntegrations client={client} />}
          {tab === 'apis' && <ReferencePage />}
          {tab === 'logs' && <LogsTabs />}
        </main>
      </div>
    </Modal>
  )
}
