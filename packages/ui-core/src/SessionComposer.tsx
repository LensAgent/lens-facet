import { h } from 'vue'
import { VueSurface } from './VueSurface.js'
import TaskComposer from './TaskComposer.vue'
import { requireRoute, LensApiError, type LensApiClient } from '@lens/api-client'
import type { ConfigOptions, SessionCreateResponse, TaskSummary } from '@lens/contracts-types'
import { connectionStore, queryKeys } from '@lens/domain'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { useStore } from 'zustand'
import { getDraft, NEW_SESSION_DRAFT_KEY, NEW_SESSION_INSTRUCTIONS_DRAFT_KEY, setDraft } from './draft-store.js'
import { getPreferences, setPreferences, usePreferences } from './local-preferences.js'
import { ErrorDetail } from './RouteRunner.js'
import { slashMenuBlocksSubmit, useSlashCommand, type SlashCategoryConfig, type SlashTopCommandConfig } from './slash-command.js'
import { deriveTitleFromPrompt } from './session-title.js'
import { useTaskList } from './task-list.js'
import { message as formatMessage, useMessages } from './messages.js'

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
 * Model and Policy preset choices come from the current Project and
 * `CORE-15`; the selected preset is submitted as `SES-02.policy_preset`. The
 * Policy page owns the named presets and their per-Capability values; the
 * composer must not substitute a Policy value such as `project_write` for a
 * preset name.
 *
 * The selected Project is supplied by App. Agents inherit its Workspaces.
 *
 * Draft persistence (2026-08-21): `message` is seeded from and written through to
 * `draft-store.ts`'s in-memory Map (fixed key `NEW_SESSION_DRAFT_KEY`, since only
 * one "new session" composer is ever mounted at a time), so navigating to an
 * existing Task and back doesn't silently drop whatever you'd started typing here.
 *
 * The optional initial instructions are sent in `SES-02`; the typed message is
 * sent via `AG-02` immediately after Session creation, which creates a `user`
 * Message and kicks the Agent — this is what actually produces an assistant reply in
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
  configureModel,
  projectId,
  onSessionSelected,
  onTaskSelected
}: {
  readonly client: LensApiClient
  readonly configureModel: (model: string) => void
  readonly projectId: string | null
  readonly onSessionSelected: (projectId: string, taskId: string, sessionId: string) => void
  readonly onTaskSelected: (projectId: string, taskId: string) => void
}) {
  const phase = useStore(connectionStore, (state) => state.phase)
  const t = useMessages()
  const queryClient = useQueryClient()
  const [message, setMessageState] = useState(() => getDraft(NEW_SESSION_DRAFT_KEY))
  const setMessage = (value: string): void => {
    setMessageState(value)
    setDraft(NEW_SESSION_DRAFT_KEY, value)
  }
  const [initialPrompt, setInitialPromptState] = useState(() => getDraft(NEW_SESSION_INSTRUCTIONS_DRAFT_KEY))
  const [suppressInitialDefault, setSuppressInitialDefault] = useState(false)
  const setInitialPrompt = (value: string): void => {
    setInitialPromptState(value)
    setDraft(NEW_SESSION_INSTRUCTIONS_DRAFT_KEY, value)
  }
  // Seeded from and written back to local preferences, so a chosen model carries to the next Task
  // instead of resetting to the Project default after every send.
  const [selectedModel, setSelectedModelState] = useState<string | null>(() => getPreferences().modelReference)
  const [selectedEffort, setSelectedEffortState] = useState<string | null>(() => getPreferences().modelReasoningEffort)
  const setSelectedModel = (value: string | null): void => {
    setSelectedModelState(value)
    setPreferences({ modelReference: value })
  }
  const setSelectedEffort = (value: string | null): void => {
    setSelectedEffortState(value)
    setPreferences({ modelReasoningEffort: value })
  }
  const [selectedPolicyPreset, setSelectedPolicyPreset] = useState<string | null>(null)
  const { enterBehavior, language } = usePreferences()

  const configOptionsQuery = useQuery({
    queryKey: queryKeys.route(client.scopeKey, 'CORE-15', {}, {}),
    queryFn: async ({ signal }) => client.request<ConfigOptions>({ route: requireRoute('CORE-15'), signal }),
    enabled: phase === 'synced',
    meta: { readRoute: '/api/v1/config/options' }
  })
  const taskListQuery = useTaskList(client)
  const configOptions = configOptionsQuery.data?.data
  const suppressInitial = configOptions?.initial_prompt_defaults_supported === true && suppressInitialDefault
  const policyPresets = configOptions?.policy_presets ?? []
  const defaultPolicyPreset = configOptions?.roles?.find((role) => role.role === 'agent')?.policy_preset
    ?? policyPresets[0]?.name
    ?? null
  const policyPreset = selectedPolicyPreset ?? defaultPolicyPreset
  const terminalAccess = policyPresets.find(option => option.name === policyPreset)?.terminal_access

  const providerModels = useMemo(() => {
    const models = configOptions?.models ?? []
    const byProvider = new Map<string, string[]>()
    for (const model of models) {
      const separator = model.model_reference.indexOf('/')
      if (separator < 0) continue
      const providerId = model.model_reference.slice(0, separator)
      const existing = byProvider.get(providerId)
      if (existing === undefined) byProvider.set(providerId, [model.model_reference])
      else existing.push(model.model_reference)
    }
    return byProvider
  }, [configOptions])

  const topCommands = useMemo<readonly SlashTopCommandConfig[]>(() => [
    { id: 'model', label: '/model', description: t.chooseModelForTask },
    { id: 'provider', label: '/provider', description: t.chooseProvider },
    { id: 'task', label: '/task', description: t.switchTask }
  ], [t])

  const categories = useMemo<readonly SlashCategoryConfig[]>(() => [
    {
      id: 'model',
      label: t.chooseModel,
      items: (configOptionsQuery.data?.data.models ?? []).map((option) => ({
        id: option.model_reference,
        label: option.model_reference,
        description: option.context_window_tokens === null ? undefined : formatMessage(t.tokenCount, { count: new Intl.NumberFormat(language === 'zh-CN' ? 'zh-CN' : 'en').format(option.context_window_tokens) })
      })),
      onPick: (item) => setSelectedModel(item.id)
    },
    {
      id: 'provider',
      label: t.chooseProviderTitle,
      items: Array.from(providerModels.entries()).map(([providerId, references]) => ({
        id: providerId,
        label: providerId,
        description: references.length === 1 ? references[0] : formatMessage(t.modelCount, { count: String(references.length) })
      })),
      onPick: (item) => {
        const references = providerModels.get(item.id)
        if (references !== undefined && references[0] !== undefined) setSelectedModel(references[0])
      }
    },
    {
      id: 'task',
      label: t.switchTaskTitle,
      items: (taskListQuery.data?.data.items ?? []).map((task) => ({ id: task.task_id, label: task.title })),
      onPick: (item) => {
        const task = taskListQuery.data?.data.items?.find((candidate) => candidate.task_id === item.id)
        if (task !== undefined) onTaskSelected(task.project_id, task.task_id)
      }
    }
  ], [configOptionsQuery.data, providerModels, taskListQuery.data, onTaskSelected, language, t])

  const slash = useSlashCommand({ message, setMessage, topCommands, categories })

  const create = useMutation({
    mutationFn: async (prompt: string): Promise<{ readonly projectId: string; readonly taskId: string; readonly sessionId: string }> => {
      if (projectId === null) throw new Error('Select a Project before starting a Task.')
      const taskResponse = await client.request<TaskSummary>({
        route: requireRoute('PRJ-08'),
        path: { project_id: projectId },
        body: { title: deriveTitleFromPrompt(prompt, 'New task') }
      })
      const taskId = taskResponse.data.task_id

      try {
        const sessionResponse = await client.request<SessionCreateResponse>({
          route: requireRoute('SES-02'),
          path: { task_id: taskId },
          body: {
            title: deriveTitleFromPrompt(prompt, 'New task'),
            ...(selectedModel === null ? {} : { model_reference: selectedModel }),
            ...(selectedEffort === null ? {} : { model_reasoning_effort: selectedEffort }),
            ...(policyPreset === null ? {} : { policy_preset: policyPreset }),
            ...(suppressInitial
              ? { initial_prompt: '' }
              : initialPrompt.trim().length === 0 ? {} : { initial_prompt: initialPrompt.trim() })
          },
          idempotencyKey: crypto.randomUUID()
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
      setInitialPrompt('')
      setSuppressInitialDefault(false)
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
  const models = configOptions?.models ?? []
  const reference = selectedModel ?? configOptions?.roles?.find(role => role.role === 'agent')?.default_model_reference
  const activeModel = models.find(option => option.model_reference === reference)
  const missing = activeModel?.credential_status === 'missing'
  const disabled = phase !== 'synced' || projectId === null || configOptionsQuery.isPending || missing
    || create.isPending || trimmed.length === 0 || slashMenuBlocksSubmit(slash.isOpen, slash.items.length)

  const submit = (): void => {
    if (disabled) return
    create.mutate(trimmed)
  }

  const efforts = activeModel?.allowed_reasoning_efforts ?? []
  const effortLabel = selectedEffort ?? activeModel?.default_reasoning_effort ?? null
  const placeholder = phase !== 'synced'
    ? t.waitingConnection
    : projectId === null
      ? t.chooseProjectToStart
      : t.promptPlaceholder

  return (
    <>
      <VueSurface className="brief-page" node={h(TaskComposer, {
        t, text: message, placeholder, locked: phase !== 'synced' || create.isPending,
        pending: create.isPending, disabled, slash, enterBehavior,
        missingCredential: missing ? formatMessage(t.missingCredential, { model: activeModel.model_reference }) : '',
        configure: () => { if (activeModel) configureModel(activeModel.model_reference) },
        models: models.map(option => option.model_reference), model: selectedModel,
        efforts, effort: effortLabel, policies: policyPresets.map(option => option.name), policy: policyPreset,
        terminalStatus: terminalAccess ? t[`terminal_${terminalAccess}`] : '',
        instructions: initialPrompt, canSuppress: configOptions?.initial_prompt_defaults_supported === true,
        suppress: suppressInitial, preview: suppressInitial ? t.noInitialInstructions : initialPrompt.trim()
          || (configOptions?.initial_prompt_default_version == null ? t.noInitialInstructions
            : formatMessage(t.configuredInitialVersion, { version: String(configOptions.initial_prompt_default_version) })),
        setText: setMessage, setInstructions: setInitialPrompt, setSuppress: setSuppressInitialDefault,
        setModel: value => { setSelectedModel(value); setSelectedEffort(null) },
        setEffort: setSelectedEffort, setPolicy: setSelectedPolicyPreset, submit
      })} />
      {submitError !== null && <ErrorDetail error={submitError} />}
    </>
  )
}


function normalizeUnknownError(error: unknown): LensApiError {
  if (error instanceof LensApiError) return error
  return new LensApiError({ message: error instanceof Error ? error.message : 'The initial agent could not be created.' })
}
