import type { LensApiClient } from '@lens/api-client'
import type { WorkspaceSummary } from '@lens/contracts-types'
import { lazy, Suspense } from 'react'
import { ControlCenterShell, SettingsPage } from './AppChrome.js'
import type { AppView } from './app-navigation.js'
import { OperationsAgents } from './OperationsAgents.js'
import { OperationsApi } from './OperationsApi.js'
import { OperationsCalls } from './OperationsCalls.js'
import { OperationsContext } from './OperationsContext.js'
import { OperationsDashboard } from './OperationsDashboard.js'
import { OperationsHistory } from './OperationsHistory.js'
import { OperationsResults } from './OperationsResults.js'
import { OperationsRuntime } from './OperationsRuntime.js'
import { OperationsTasks } from './OperationsTasks.js'

const settingsLoaders = {
  general: () => import('./SettingsGeneral.js'),
  models: () => import('./SettingsModels.js'),
  roles: () => import('./SettingsAgents.js'),
  policy: () => import('./SettingsPolicy.js'),
  tools: () => import('./SettingsTools.js'),
  integrations: () => import('./SettingsIntegrations.js'),
  logs: () => import('./LogsTabs.js')
}

const SettingsGeneral = lazy(() => settingsLoaders.general().then((module) => ({ default: module.SettingsGeneral })))
const SettingsModels = lazy(() => settingsLoaders.models().then((module) => ({ default: module.SettingsModels })))
const SettingsAgents = lazy(() => settingsLoaders.roles().then((module) => ({ default: module.SettingsAgents })))
const SettingsPolicy = lazy(() => settingsLoaders.policy().then((module) => ({ default: module.SettingsPolicy })))
const SettingsTools = lazy(() => settingsLoaders.tools().then((module) => ({ default: module.SettingsTools })))
const SettingsIntegrations = lazy(() => settingsLoaders.integrations().then((module) => ({ default: module.SettingsIntegrations })))
const LogsTabs = lazy(() => settingsLoaders.logs().then((module) => ({ default: module.LogsTabs })))

export function prefetchControlCenterViews(): void {
  for (const load of Object.values(settingsLoaders)) void load()
}

export function ControlCenterContent({
  activeView,
  client,
  defaultTaskId,
  onBack,
  onNavigate,
  onOpenTask,
  onWorkspaceSelected,
  workspaceId,
  workspaces
}: {
  readonly activeView: AppView
  readonly client: LensApiClient
  readonly defaultTaskId: string
  readonly onBack: () => void
  readonly onNavigate: (view: AppView) => void
  readonly onOpenTask: (projectId: string, taskId: string) => void
  readonly onWorkspaceSelected: (workspaceId: string) => void
  readonly workspaceId: string | null
  readonly workspaces: readonly WorkspaceSummary[]
}) {
  return (
    <ControlCenterShell activeView={activeView} onBack={onBack} onNavigate={onNavigate}>
      {activeView === 'tasks' && <OperationsTasks client={client} defaultTaskId={defaultTaskId} />}
      {activeView === 'agents' && <OperationsAgents client={client} defaultTaskId={defaultTaskId} />}
      {activeView === 'dashboard' && <OperationsDashboard client={client} onOpenTasks={onOpenTask} />}
      {activeView === 'calls' && (
        <OperationsCalls
          client={client}
          onWorkspaceSelected={onWorkspaceSelected}
          workspaceId={workspaceId}
          workspaces={workspaces}
        />
      )}
      {activeView === 'history' && <OperationsHistory client={client} />}
      {activeView === 'context' && <OperationsContext client={client} />}
      {activeView === 'results' && <OperationsResults client={client} />}
      {activeView === 'runtime' && <OperationsRuntime client={client} />}
      {activeView === 'api' && <OperationsApi client={client} />}
      <Suspense fallback={<div className="settings-section"><p className="settings-note">Loading...</p></div>}>
        {activeView === 'general' && <SettingsPage><SettingsGeneral /></SettingsPage>}
        {activeView === 'models' && <SettingsPage><SettingsModels client={client} /></SettingsPage>}
        {activeView === 'roles' && <SettingsPage><SettingsAgents client={client} /></SettingsPage>}
        {activeView === 'policy' && <SettingsPage><SettingsPolicy client={client} /></SettingsPage>}
        {activeView === 'tools' && <SettingsPage><SettingsTools client={client} /></SettingsPage>}
        {activeView === 'mcp' && <SettingsPage><SettingsIntegrations client={client} section="mcp" /></SettingsPage>}
        {activeView === 'lsp' && <SettingsPage><SettingsIntegrations client={client} section="lsp" /></SettingsPage>}
        {activeView === 'logs' && <SettingsPage><LogsTabs /></SettingsPage>}
      </Suspense>
    </ControlCenterShell>
  )
}
