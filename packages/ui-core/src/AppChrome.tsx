import type { LensApiClient } from '@lens/api-client'
import { connectionStore, type SyncController } from '@lens/domain'
import { Alert, Button, Code, Group, UnstyledButton } from '@mantine/core'
import { Activity, Cable, ChevronRight, CircleAlert, RefreshCw, Settings, ShieldCheck } from 'lucide-react'
import type { ReactNode } from 'react'
import { useStore } from 'zustand'
import { NAV_GROUPS, type AppView } from './app-navigation.js'
import { ResizableSplit } from './ResizableSplit.js'

export function SidebarFooter({
  client,
  isSettingsActive,
  onOpenDiagnostics,
  onOpenSettings
}: {
  readonly client: LensApiClient
  readonly isSettingsActive: boolean
  readonly onOpenDiagnostics: () => void
  readonly onOpenSettings: () => void
}) {
  const phase = useStore(connectionStore, (state) => state.phase)
  return (
    <div className="sidebar-status">
      <Button
        fullWidth
        justify="flex-start"
        leftSection={<Cable size={15} />}
        onClick={onOpenDiagnostics}
        title={`${phaseLabel(phase)} - ${client.identity.clientId}`}
        variant="subtle"
      >
        {phaseLabel(phase)}
      </Button>
      <Button
        fullWidth
        justify="flex-start"
        leftSection={<Settings size={16} />}
        onClick={onOpenSettings}
        variant={isSettingsActive ? 'filled' : 'subtle'}
      >
        Settings
      </Button>
    </div>
  )
}

export function ControlCenterShell({
  activeView,
  children,
  onBack,
  onNavigate
}: {
  readonly activeView: AppView
  readonly children: ReactNode
  readonly onBack: () => void
  readonly onNavigate: (view: AppView) => void
}) {
  const activeGroup = NAV_GROUPS.find((group) => group.items.some((item) => item.id === activeView))
    ?? NAV_GROUPS.find((group) => group.id === 'diagnostics')
    ?? NAV_GROUPS[0]
  return (
    <div className="control-center">
      <header className="control-center-header">
        <Button leftSection={<ChevronRight size={14} className="control-center-header__back" />} onClick={onBack} variant="subtle">Back to session</Button>
        <span>{activeGroup?.label ?? 'Settings'}</span>
      </header>
      <ResizableSplit className="control-center-body" initialSize={208} maxSize={288} minSize={168} storageKey="control-center-nav">
        <nav className="control-center-nav" aria-label="Control center sections">
          {activeGroup === undefined ? null : [activeGroup].map((group) => (
            <div className="control-center-nav__group" key={group.id} role="group" aria-label={group.label}>
              <div className="control-center-nav__group-label">{group.label}</div>
              {group.items.map((item) => {
                const Icon = item.icon
                return (
                  <UnstyledButton
                    aria-current={activeView === item.id ? 'page' : undefined}
                    className={activeView === item.id ? 'control-center-nav__item is-active' : 'control-center-nav__item'}
                    key={item.id}
                    onClick={() => onNavigate(item.id)}
                    type="button"
                  >
                    <Icon size={15} /><span>{item.label}</span>
                  </UnstyledButton>
                )
              })}
            </div>
          ))}
        </nav>
        <div className="control-center-content">{children}</div>
      </ResizableSplit>
    </div>
  )
}

export function SettingsPage({ children }: { readonly children: ReactNode }) {
  return <div className="control-center-settings">{children}</div>
}

export function ConnectionBanner({ sync }: { readonly sync: SyncController }) {
  const phase = useStore(connectionStore, (state) => state.phase)
  const detail = useStore(connectionStore, (state) => state.detail)
  const retry = useStore(connectionStore, (state) => state.nextRetryAt)
  if (phase === 'synced') return null
  if (phase === 'pair-gate') {
    return (
      <Alert color="yellow" icon={<ShieldCheck size={20} />} title="Device approval required">
        <Group align="flex-end" justify="space-between" wrap="wrap">
          <p>Set this browser&apos;s <Code>isVerified</Code> value in <Code>config/pair.json</Code>. Approval is detected automatically.</p>
          <Group gap="xs">
            <Button leftSection={<RefreshCw size={15} />} onClick={() => sync.reconnect()} variant="light">Retry</Button>
          </Group>
        </Group>
      </Alert>
    )
  }
  return (
    <Alert
      color={phase === 'error' ? 'red' : 'blue'}
      icon={phase === 'error' ? <CircleAlert size={20} /> : <Activity size={20} />}
      title={phaseLabel(phase)}
    >
      <Group align="flex-end" justify="space-between" wrap="wrap">
        <p>{detail}{retry === null ? '' : ` Next retry ${new Date(retry).toLocaleTimeString()}.`}</p>
        <Button leftSection={<RefreshCw size={15} />} onClick={() => sync.reconnect()} size="xs" variant="light">Reconnect</Button>
      </Group>
    </Alert>
  )
}

function phaseLabel(phase: string): string {
  return ({
    disconnected: 'Disconnected', health: 'Health check', ready: 'Ready check', subscribing: 'Subscribing',
    snapshot: 'Snapshot', synced: 'Synchronized', resyncing: 'Resynchronizing', 'pair-gate': 'PairGate', error: 'Error'
  } as Record<string, string>)[phase] ?? phase
}
