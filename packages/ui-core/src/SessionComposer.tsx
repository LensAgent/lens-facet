import { LensApiError, ROUTE_BY_ID, type LensApiClient, type RouteDefinition } from '@lens/api-client'
import type { ConfigOptions, SessionCreateResponse, TaskSummary } from '@lens/contracts-types'
import { connectionStore, queryKeys } from '@lens/domain'
import { ActionIcon, Alert, Badge, Button, Group, Textarea, Tooltip } from '@mantine/core'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowUp, CircleAlert, Settings, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useStore } from 'zustand'
import { getDraft, NEW_SESSION_DRAFT_KEY, setDraft } from './draft-store.js'
import { shouldSubmitOnEnter, usePreferences } from './local-preferences.js'
import { PolicyModeControl } from './PolicyModeControl.js'
import { policyModeItems } from './policy-mode.js'
import { ErrorDetail } from './RouteRunner.js'
import { slashMenuBlocksSubmit, useSlashCommand, type SlashCategoryConfig, type SlashTopCommandConfig } from './slash-command.js'
import { SlashMenu } from './SlashMenu.js'
import { useTaskList } from './task-list.js'
import { createSessionAttempt, DEFAULT_SESSION_TITLE, sessionRecoveryStore } from './session-create.js'

/**
 * Raised once `PRJ-08` (Task create) has succeeded but atomic `SES-02` Session
 * creation failed. The Task already exists, so the caller navigates to it instead
 * of leaving the user on a dead landing screen.
 */
class PartialSessionError extends Error {
  constructor(readonly projectId: string, readonly taskId: string, override readonly cause: unknown) {
    super('The Task was created, but the Session could not be created.')
  }
}

/**
 * Landing / session-creation composer (Phase 2 of the redesign).
 *
 * Model and Policy preset choices come from the current Project and
 * `CORE-15`; the selected preset is submitted as `SES-02.policy_preset`. The
 * Policy page owns the named presets and their per-Capability values; the
 * composer must not substitute a Policy value such as `workspace_write` for a
 * preset name.
 *
 * Project and Workspace are NOT chosen here (2026-08-27) — the active Project
 * and its default Workspace are resolved automatically by `App.tsx` (see its
 * `useEffect` auto-selection) and passed in as plain `projectId`/`workspaceId`.
 * Manual Project/Workspace switching and file browsing live in the sidebar's
 * Project switcher (`SidebarProjectInfo`) instead of being duplicated on this
 * landing screen.
 *
 * Draft persistence (2026-08-21): `message` is seeded from and written through to
 * `draft-store.ts`'s in-memory Map (fixed key `NEW_SESSION_DRAFT_KEY`, since only
 * one "new session" composer is ever mounted at a time), so navigating to an
 * existing Task and back doesn't silently drop whatever you'd started typing here.
 *
 * `SES-02.initial_message` atomically creates the Session, opening user Message,
 * and PendingMessage. Facet must not repeat that message through `AG-02`.
 *
 * "/" command menu (2026-08-17): `/model` picks the model for the Agent about to be
 * created (from `CORE-15` `ConfigOptions.models` — the real, connected backend's
 * catalog, not a hardcoded list). `/provider` is a pure navigation shortcut to
 * Settings → Models (no new backend behavior). `/mode` maps the product-facing
 * Plan/Execute choices to the raw Policy preset names returned by `CORE-15`.
 * `/task` (renamed from `/session`
 * 2026-08-22 to match the sitewide "Session" → "Task" wording change) switches to
 * an existing task instead of creating a new one. There is deliberately no
 * `/agent` here — a new task has no Agent yet; that command only exists in
 * `ChatView.tsx`.
 */
export function SessionComposer({
  client,
  projectId,
  workspaceId,
  onSessionSelected,
  onTaskSelected,
  onOpenModelSettings
}: {
  readonly client: LensApiClient
  readonly projectId: string | null
  readonly workspaceId: string | null
  readonly onSessionSelected: (projectId: string, taskId: string, sessionId: string) => void
  readonly onTaskSelected: (projectId: string, taskId: string) => void
  readonly onOpenModelSettings: () => void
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
  const defaultModel = configOptions?.roles.find((role) => role.role === 'agent')?.default_model_reference ?? null
  const effectiveModel = selectedModel ?? defaultModel
  const effectiveModelOption = configOptions?.models.find((option) => option.model_reference === effectiveModel)
  const credentialMissing = effectiveModelOption?.credential_status === 'missing'

  const providerModels = useMemo(() => {
    const models = configOptions?.models ?? []
    const byProvider = new Map<string, string[]>()
    for (const model of models) {
      const providerId = model.provider_id
      const existing = byProvider.get(providerId)
      if (existing === undefined) byProvider.set(providerId, [model.model_reference])
      else existing.push(model.model_reference)
    }
    return byProvider
  }, [configOptions])

  const topCommands = useMemo<readonly SlashTopCommandConfig[]>(() => [
    { id: 'model', label: '/model', description: 'Choose the model for this new task' },
    { id: 'mode', label: '/mode', description: 'Choose how this task can act' },
    { id: 'provider', label: '/provider', description: 'Choose a configured provider' },
    { id: 'task', label: '/task', description: 'Switch to an existing task' }
  ], [])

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
      id: 'mode',
      label: 'Choose a mode',
      items: policyModeItems(policyPresets),
      onPick: (item) => setSelectedPolicyPreset(item.id)
    },
    {
      id: 'provider',
      label: 'Choose a provider',
      items: Array.from(providerModels.entries()).map(([providerId, references]) => ({
        id: providerId,
        label: providerId,
        description: references.length === 1 ? references[0] : `${references.length} models`
      })),
      onPick: (item) => {
        const references = providerModels.get(item.id)
        if (references !== undefined && references[0] !== undefined) setSelectedModel(references[0])
      }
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
  ], [configOptionsQuery.data, policyPresets, providerModels, taskListQuery.data, onTaskSelected])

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
      const attempt = createSessionAttempt({
        title: DEFAULT_SESSION_TITLE,
        initialMessage: prompt,
        modelReference: selectedModel,
        policyPreset,
        workspaceId
      })
      sessionRecoveryStore.set({ projectId, taskId, ...attempt })

      try {
        const sessionResponse = await client.request<SessionCreateResponse>({
          route: requireRoute('SES-02'),
          path: { task_id: taskId },
          body: attempt.body,
          idempotencyKey: attempt.idempotencyKey
        })
        const sessionId = sessionResponse.data.session.session_id
        sessionRecoveryStore.clear(taskId)
        return { projectId, taskId, sessionId }
      } catch (error) {
        throw new PartialSessionError(projectId, taskId, error)
      }
    },
    onSuccess: async (result) => {
      setMessage('')
      setSelectedModel(null)
      setSelectedPolicyPreset(null)
      await queryClient.invalidateQueries()
      onSessionSelected(result.projectId, result.taskId, result.sessionId)
    },
    onError: (error) => {
      if (error instanceof PartialSessionError) {
        void queryClient.invalidateQueries()
        onTaskSelected(error.projectId, error.taskId)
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
    || configOptionsQuery.isPending || credentialMissing || create.isPending || trimmed.length === 0
    || slashMenuBlocksSubmit(slash.isOpen, slash.items.length)

  const submit = (): void => {
    if (disabled) return
    create.mutate(trimmed)
  }

  return (
    <div className="session-landing">
      <div className="session-landing__mark">LF</div>
      <h1>New task</h1>
      <div className="composer-pills-row">
        <PolicyModeControl
          disabled={configOptionsQuery.isPending || create.isPending}
          presets={policyPresets}
          value={policyPreset}
          onChange={setSelectedPolicyPreset}
        />
      </div>
      {selectedModel !== null && (
        <Group gap="xs">
          <Badge color="gray" variant="light">Model: {selectedModel}</Badge>
          <Tooltip label="Clear selected model">
            <ActionIcon aria-label="Clear selected model" onClick={() => setSelectedModel(null)} size="xs"><X size={13} /></ActionIcon>
          </Tooltip>
        </Group>
      )}
      {credentialMissing && (
        <Alert color="red" icon={<CircleAlert size={18} />} title="Model unavailable">
          <p>The selected Provider credential is missing from Lens Core.</p>
          <Button leftSection={<Settings size={14} />} onClick={onOpenModelSettings} size="xs" variant="light">Open model settings</Button>
        </Alert>
      )}
      {configOptionsQuery.error !== null && <ErrorDetail error={normalizeUnknownError(configOptionsQuery.error)} />}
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
