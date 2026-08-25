import { LensApiError, ROUTE_BY_ID, type LensApiClient, type RouteDefinition } from '@lens/api-client'
import type { ConfigOptions, ProjectSummary, SessionCreateResponse, TaskSummary, WorkspaceSummary } from '@lens/contracts-types'
import { connectionStore, queryKeys } from '@lens/domain'
import { ActionIcon, Badge, Button, Group, NativeSelect, Textarea, Tooltip } from '@mantine/core'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowUp, FolderTree, Plus, ShieldCheck, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useStore } from 'zustand'
import { getDraft, NEW_SESSION_DRAFT_KEY, setDraft } from './draft-store.js'
import { shouldSubmitOnEnter, usePreferences } from './local-preferences.js'
import { ErrorDetail } from './RouteRunner.js'
import { slashMenuBlocksSubmit, useSlashCommand, type SlashCategoryConfig, type SlashTopCommandConfig } from './slash-command.js'
import { SlashMenu } from './SlashMenu.js'
import { useTaskList } from './task-list.js'

/**
 * Raised once `TASK-02` (Task create) has already succeeded, whether the failure that
 * follows is `SES-02` (Session and Root Agent create) or `AG-02` (send the opening
 * message). The Task (and possibly the Session) already exist at this point, so the caller still
 * navigates to it instead of leaving the user on a dead landing screen.
 */
class PartialSessionError extends Error {
  constructor(readonly projectId: string, readonly taskId: string, override readonly cause: unknown, readonly sessionId: string | null = null) {
    super('The Task was created, but the Session could not be created.')
  }
}

/**
 * Landing / session-creation composer (Phase 2 of the redesign).
 *
 * Project, Workspace, Model and Policy preset choices come from the current
 * Project and `CORE-15`; the selected preset is submitted as
 * `SES-02.policy_preset`. The Policy page owns the named presets and their per-
 * Capability values; the composer must not substitute a Policy value such as
 * `project_write` for a preset name.
 *
 * Draft persistence (2026-08-21): `message` is seeded from and written through to
 * `draft-store.ts`'s in-memory Map (fixed key `NEW_SESSION_DRAFT_KEY`, since only
 * one "new session" composer is ever mounted at a time), so navigating to an
 * existing Task and back doesn't silently drop whatever you'd started typing here.
 *
 * The Session is created without `SES-02`'s `initial_prompt`; the typed message is
 * sent via `AG-02` immediately after Session creation, which creates a `user`
 * Message and kick the Agent — this is what actually produces an assistant reply in
 * the Phase 3 `ChatView` for the first turn.
 *
 * "/" command menu (2026-08-17): `/model` picks the model for the Agent about to be
 * created (from `CORE-15` `ConfigOptions.models` — the real, connected backend's
 * catalog, not a hardcoded list). `/provider` is a pure navigation shortcut to
 * Settings → Models (no new backend behavior). `/task` (renamed from `/session`
 * 2026-08-22 to match the sitewide "Session" → "Task" wording change) switches to
 * an existing task instead of creating a new one. There is deliberately no
 * `/agent` here — a new task has no Agent yet; that command only exists in
 * `ChatView.tsx`.
 */
export function SessionComposer({
  client,
  projectId,
  projectName,
  projects,
  workspaceId,
  workspaces,
  onProjectSelected,
  onWorkspaceSelected,
  onSessionSelected,
  onTaskSelected,
  onOpenSettingsTab,
  onOpenProject,
  onCreateProject
}: {
  readonly client: LensApiClient
  readonly projectId: string | null
  readonly projectName: string | null
  readonly projects: readonly ProjectSummary[]
  readonly workspaceId: string | null
  readonly workspaces: readonly WorkspaceSummary[]
  readonly onProjectSelected: (projectId: string) => void
  readonly onWorkspaceSelected: (workspaceId: string) => void
  readonly onSessionSelected: (projectId: string, taskId: string, sessionId: string) => void
  readonly onTaskSelected: (projectId: string, taskId: string) => void
  readonly onOpenSettingsTab: (tab: 'models') => void
  readonly onOpenProject: () => void
  readonly onCreateProject: () => void
}) {
  const phase = useStore(connectionStore, (state) => state.phase)
  const queryClient = useQueryClient()
  const [message, setMessageState] = useState(() => getDraft(NEW_SESSION_DRAFT_KEY))
  const setMessage = (value: string): void => {
    setMessageState(value)
    setDraft(NEW_SESSION_DRAFT_KEY, value)
  }
  const [selectedModel, setSelectedModel] = useState<string | null>(null)
  const [selectedPolicyPreset, setSelectedPolicyPreset] = useState<string | null>(null)
  const { enterBehavior } = usePreferences()

  const configOptionsQuery = useQuery({
    queryKey: queryKeys.route(client.scopeKey, 'CORE-15', {}, {}),
    queryFn: async ({ signal }) => client.request<ConfigOptions>({ route: requireRoute('CORE-15'), signal }),
    enabled: phase === 'synced',
    meta: { readRoute: '/api/v1/config/options' }
  })
  const taskListQuery = useTaskList(client)
  const configOptions = configOptionsQuery.data?.data
  const policyPresets = configOptions?.policy_presets ?? []
  const defaultPolicyPreset = configOptions?.roles.find((role) => role.role === 'agent')?.policy_preset
    ?? policyPresets[0]?.name
    ?? null
  const policyPreset = selectedPolicyPreset ?? defaultPolicyPreset

  const topCommands = useMemo<readonly SlashTopCommandConfig[]>(() => [
    { id: 'model', label: '/model', description: 'Choose the model for this new task' },
    { id: 'provider', label: '/provider', description: 'Open Settings → Models to connect a provider', action: () => onOpenSettingsTab('models') },
    { id: 'task', label: '/task', description: 'Switch to an existing task' }
  ], [onOpenSettingsTab])

  const categories = useMemo<readonly SlashCategoryConfig[]>(() => [
    {
      id: 'model',
      label: 'Choose a model',
      items: (configOptionsQuery.data?.data.models ?? []).map((option) => ({
        id: option.model_reference,
        label: option.model_reference,
        description: option.context_window_tokens === null ? undefined : `${option.context_window_tokens.toLocaleString()} tokens`
      })),
      onPick: (item) => setSelectedModel(item.id)
    },
    {
      id: 'task',
      label: 'Switch to a task',
      items: (taskListQuery.data?.data.items ?? []).map((task) => ({ id: task.task_id, label: task.title })),
      onPick: (item) => {
        const task = taskListQuery.data?.data.items.find((candidate) => candidate.task_id === item.id)
        if (task !== undefined) onTaskSelected(task.project_id, task.task_id)
      }
    }
  ], [configOptionsQuery.data, taskListQuery.data, onTaskSelected])

  const slash = useSlashCommand({ message, setMessage, topCommands, categories })

  const create = useMutation({
    mutationFn: async (prompt: string): Promise<{ readonly projectId: string; readonly taskId: string; readonly sessionId: string }> => {
      if (projectId === null) throw new Error('Select a Project before starting a Task.')
      if (workspaceId === null) throw new Error('Select a Workspace before starting a Task.')
      const taskResponse = await client.request<TaskSummary>({
        route: requireRoute('PRJ-08'),
        path: { project_id: projectId },
        body: { title: deriveTitle(prompt) }
      })
      const taskId = taskResponse.data.task_id

      try {
        const sessionResponse = await client.request<SessionCreateResponse>({
          route: requireRoute('SES-02'),
          path: { task_id: taskId },
          body: {
            title: deriveTitle(prompt),
            ...(selectedModel === null ? {} : { model_reference: selectedModel }),
            ...(policyPreset === null ? {} : { policy_preset: policyPreset }),
            workspace_id: workspaceId
          }
        })
        const sessionId = sessionResponse.data.session.session_id
        try {
          await client.request({
            route: requireRoute('AG-02'),
            path: { agent_id: sessionResponse.data.agent.agent_id },
            body: { text: prompt },
            idempotencyKey: crypto.randomUUID()
          })
        } catch (error) {
          throw new PartialSessionError(projectId, taskId, error, sessionId)
        }
        return { projectId, taskId, sessionId }
      } catch (error) {
        if (error instanceof PartialSessionError) throw error
        throw new PartialSessionError(projectId, taskId, error)
      }
    },
    onSuccess: (result) => {
      setMessage('')
      setSelectedModel(null)
      setSelectedPolicyPreset(null)
      void queryClient.invalidateQueries()
      onSessionSelected(result.projectId, result.taskId, result.sessionId)
    },
    onError: (error) => {
      if (error instanceof PartialSessionError) {
        void queryClient.invalidateQueries()
        if (error.sessionId === null) onTaskSelected(error.projectId, error.taskId)
        else onSessionSelected(error.projectId, error.taskId, error.sessionId)
      }
    }
  })

  const trimmed = message.trim()
  const submitError = create.error instanceof PartialSessionError
    ? normalizeUnknownError(create.error.cause)
    : create.error instanceof LensApiError
      ? create.error
      : create.error !== null
        ? new LensApiError({ message: create.error.message })
        : null
  const disabled = phase !== 'synced' || projectId === null || workspaceId === null
    || create.isPending || trimmed.length === 0 || slashMenuBlocksSubmit(slash.isOpen, slash.items.length)

  const submit = (): void => {
    if (disabled) return
    create.mutate(trimmed)
  }

  return (
    <div className="session-landing">
      <div className="session-landing__mark">LF</div>
      <h1>New task</h1>
      <div className="composer-pills-row">
        <label className="composer-scope-control">
          <span>Project</span>
          <NativeSelect
            aria-label="Project"
            disabled={create.isPending || projects.length === 0}
            leftSection={<FolderTree size={14} />}
            value={projectId ?? ''}
            onChange={(event) => {
              if (event.target.value.length > 0) onProjectSelected(event.target.value)
            }}
          >
            {projects.length === 0 && <option value="">No Projects available</option>}
            {projects.map((project) => <option key={project.project_id} value={project.project_id}>{project.name}</option>)}
          </NativeSelect>
        </label>
        <label className="composer-scope-control">
          <span>Workspace</span>
          <NativeSelect
            aria-label="Workspace"
            disabled={create.isPending || projectId === null || workspaces.length === 0}
            value={workspaceId ?? ''}
            onChange={(event) => {
              if (event.target.value.length > 0) onWorkspaceSelected(event.target.value)
            }}
          >
            {workspaces.length === 0 && <option value="">No Workspaces available</option>}
            {workspaces.map((workspace) => (
              <option key={workspace.workspace_id} value={workspace.workspace_id}>
                {workspace.name}{workspace.is_default ? ' (default)' : ''}
              </option>
            ))}
          </NativeSelect>
        </label>
        <Button
          leftSection={projects.length === 0 ? <Plus size={14} /> : <FolderTree size={14} />}
          onClick={projects.length === 0 ? onCreateProject : onOpenProject}
          title={projects.length === 0 ? 'Create a Project' : `Browse files and manage Workspaces for ${projectName ?? 'the active Project'}`}
          variant="light"
        >
          {projects.length === 0 ? 'New Project' : 'Files'}
        </Button>
        <NativeSelect
          aria-label="Policy preset"
          disabled={configOptionsQuery.isPending || policyPresets.length === 0}
          leftSection={<ShieldCheck size={14} />}
          value={policyPreset ?? ''}
          onChange={(event) => setSelectedPolicyPreset(event.target.value.length > 0 ? event.target.value : null)}
        >
          {policyPresets.length === 0 && <option value="">No policy presets available</option>}
          {policyPresets.map((preset) => <option key={preset.name} value={preset.name}>{preset.name}</option>)}
        </NativeSelect>
      </div>
      {selectedModel !== null && (
        <Group gap="xs">
          <Badge color="gray" variant="light">Model: {selectedModel}</Badge>
          <Tooltip label="Clear selected model">
            <ActionIcon aria-label="Clear selected model" onClick={() => setSelectedModel(null)} size="xs"><X size={13} /></ActionIcon>
          </Tooltip>
        </Group>
      )}
      <div className="composer-wrap">
        {slash.isOpen && (
          <SlashMenu
            items={slash.items}
            activeIndex={slash.activeIndex}
            stageLabel={slash.stageLabel}
            onHover={slash.setActiveIndex}
            onSelect={slash.select}
          />
        )}
        <div className="composer">
          <Textarea
            className="composer__field"
            minRows={3}
            placeholder={phase === 'synced' ? 'What should Lens do?' : 'Waiting for connection…'}
            value={message}
            disabled={phase !== 'synced' || create.isPending}
            onChange={(event) => setMessage(event.target.value)}
            onKeyDown={(event) => {
              if (slash.onKeyDown({
                key: event.key,
                isComposing: event.nativeEvent.isComposing,
                keyCode: event.nativeEvent.keyCode,
                preventDefault: () => event.preventDefault()
              })) return
              if (shouldSubmitOnEnter({
                key: event.key,
                shiftKey: event.shiftKey,
                metaKey: event.metaKey,
                ctrlKey: event.ctrlKey,
                isComposing: event.nativeEvent.isComposing,
                keyCode: event.nativeEvent.keyCode
              }, enterBehavior)) {
                event.preventDefault()
                submit()
              }
            }}
          />
          <Tooltip label="Start task">
            <ActionIcon aria-label="Start task" disabled={disabled} loading={create.isPending} onClick={submit}>
              <ArrowUp size={18} />
            </ActionIcon>
          </Tooltip>
        </div>
      </div>
      {submitError !== null && <ErrorDetail error={submitError} />}
    </div>
  )
}

function deriveTitle(prompt: string): string {
  const collapsed = prompt.replace(/\s+/gu, ' ').trim()
  if (collapsed.length === 0) return 'New task'
  return collapsed.length > 80 ? `${collapsed.slice(0, 79)}…` : collapsed
}

function requireRoute(id: string): RouteDefinition {
  const route = ROUTE_BY_ID.get(id)
  if (route === undefined) throw new Error(`Missing ${id} Route Catalog entry.`)
  return route
}

function normalizeUnknownError(error: unknown): LensApiError {
  if (error instanceof LensApiError) return error
  return new LensApiError({ message: error instanceof Error ? error.message : 'The initial agent could not be created.' })
}
