import type { LensApiClient } from '@lens/api-client'
import type { ProjectSummary, WorkspaceSummary } from '@lens/contracts-types'
import { navigation, type SyncController } from '@lens/domain'
import type { QueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'
import { getPreferences, setPreferences, type LocalPreferences } from './local-preferences.js'

export function useProjectSwitch(input: {
  readonly client: LensApiClient
  readonly queryClient: QueryClient
  readonly sync: SyncController
  readonly projects: readonly ProjectSummary[]
  readonly workspaces: readonly WorkspaceSummary[]
  readonly selectedProjectId: string | null
  readonly activeProjectId: string | null
  readonly selectedWorkspaceId: string | null
  readonly preferences: LocalPreferences
}) {
  const { client, queryClient, sync, projects, workspaces, selectedProjectId, activeProjectId, selectedWorkspaceId, preferences } = input

  const switchScope = (projectId: string | null): void => {
    const previousScope = client.scopeKey
    client.setProjectId(projectId)
    void queryClient.cancelQueries({ queryKey: ['lens', previousScope] }).finally(() => {
      if (client.scopeKey !== previousScope) queryClient.removeQueries({ queryKey: ['lens', previousScope] })
    }).catch(() => {})
    if (projectId !== null) setPreferences({ activeProjectId: projectId })
    sync.reconnect()
  }

  const coordinateProject = (projectId: string, changed: boolean): void => {
    if (client.projectId !== projectId) switchScope(projectId)
    else if (changed) setPreferences({ activeProjectId: projectId })
  }

  const activateProject = (projectId: string, resetNavigation: boolean): void => {
    if (navigation().projectId === projectId && client.projectId === projectId) return
    coordinateProject(projectId, navigation().selectProject(projectId, { resetSurface: resetNavigation }))
  }

  const rememberWorkspace = (projectId: string, workspaceId: string): void => {
    setPreferences({ activeWorkspaceByProject: { ...getPreferences().activeWorkspaceByProject, [projectId]: workspaceId } })
  }

  const activateWorkspace = (workspaceId: string): void => {
    if (activeProjectId === null) return
    navigation().selectWorkspace(activeProjectId, workspaceId)
    rememberWorkspace(activeProjectId, workspaceId)
  }

  const selectWorkspace = (projectId: string, workspaceId: string): void => {
    coordinateProject(projectId, navigation().selectWorkspace(projectId, workspaceId))
    rememberWorkspace(projectId, workspaceId)
  }

  const openProject = (workspaceToOpen: string | null = selectedWorkspaceId): void => {
    if (workspaceToOpen !== null) activateWorkspace(workspaceToOpen)
    navigation().setProjectModalOpen(true)
  }

  const openTask = (projectId: string, taskId: string, sessionId: string | null = null): void => {
    coordinateProject(projectId, navigation().openTask(projectId, taskId, sessionId))
  }

  useEffect(() => {
    if (projects.length === 0) return
    if (client.projectId !== null && !projects.some(project => project.project_id === client.projectId)) {
      switchScope(null)
      return
    }
    const desired = projects.find(project => project.project_id === selectedProjectId)
      ?? projects.find(project => project.project_id === preferences.activeProjectId)
      ?? projects[0]
    if (desired !== undefined && (selectedProjectId !== desired.project_id || client.projectId !== desired.project_id)) {
      activateProject(desired.project_id, false)
    }
  }, [client, preferences.activeProjectId, projects, selectedProjectId, sync])

  useEffect(() => {
    if (activeProjectId === null || workspaces.length === 0) {
      if (selectedWorkspaceId !== null) navigation().hydrate({ workspaceId: null })
      return
    }
    if (selectedWorkspaceId !== null && workspaces.some(workspace => workspace.workspace_id === selectedWorkspaceId)) return
    const preferred = preferences.activeWorkspaceByProject[activeProjectId]
    const next = workspaces.find(workspace => workspace.workspace_id === preferred)
      ?? workspaces.find(workspace => workspace.is_default)
      ?? workspaces[0]
    if (next !== undefined) activateWorkspace(next.workspace_id)
  }, [activeProjectId, preferences.activeWorkspaceByProject, selectedWorkspaceId, workspaces])

  return { activateProject, activateWorkspace, selectWorkspace, openProject, openTask }
}
