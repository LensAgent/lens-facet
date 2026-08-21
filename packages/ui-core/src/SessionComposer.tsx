import { LensApiError, ROUTE_BY_ID, type LensApiClient, type RouteDefinition } from '@lens/api-client'
import type { AgentSummary, ConfigOptions, TaskSummary } from '@lens/contracts-types'
import { connectionStore, queryKeys } from '@lens/domain'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowUp, ChevronDown, FolderTree, ShieldCheck, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useStore } from 'zustand'
import { getDraft, NEW_SESSION_DRAFT_KEY, setDraft } from './draft-store.js'
import { shouldSubmitOnEnter, setPreferences, usePreferences, type DefaultPermission } from './local-preferences.js'
import { ErrorDetail } from './RouteRunner.js'
import { useSlashCommand, type SlashCategoryConfig, type SlashTopCommandConfig } from './slash-command.js'
import { SlashMenu } from './SlashMenu.js'
import { useTaskList } from './task-list.js'

/**
 * Raised once `TASK-02` (Task create) has already succeeded, whether the failure that
 * follows is `TASK-05` (Root Agent create) or `AG-02` (send the opening message). The
 * Task (and possibly the Agent) already exist at this point, so the caller still
 * navigates to it instead of leaving the user on a dead landing screen.
 */
class PartialSessionError extends Error {
  constructor(readonly taskId: string, override readonly cause: unknown) {
    super('The task was created, but a follow-up step failed.')
  }
}

const PERMISSION_OPTIONS: ReadonlyArray<{ readonly value: DefaultPermission; readonly label: string }> = [
  { value: 'read_only', label: 'Read only' },
  { value: 'workspace_write', label: 'Workspace write' },
  { value: 'external', label: 'External' },
  { value: 'ask', label: 'Ask' },
  { value: 'auto_approve', label: 'Auto approve' }
]

/**
 * Landing / session-creation composer (Phase 2 of the redesign).
 *
 * Per `docs/design/webui-chat-redesign-plan.md` §2, the Workspace selector and the
 * Mode (Standard/Code/Minimal/Creator) selector are intentionally not implemented in
 * v1 — the Agent Policy preset always comes from the backend's default `roles.agent`
 * (no `policy_preset` is sent). The model, however, is now user-choosable via the
 * `/model` slash command below (2026-08-17): unlike Mode/policy, this only sets the
 * `model_reference` field `TASK-05` already accepts, it doesn't add any new backend
 * surface.
 *
 * The "Default permission" selector moved here from Settings → General (2026-08-21)
 * to sit next to "Open Workspace" — it is still the same purely client-local,
 * not-yet-applied preference (`local-preferences.ts`); moving it doesn't make it
 * take effect, it just puts it next to the one workspace-adjacent feature that
 * exists so far (`WorkspaceModal.tsx`, itself read-only and Policy-independent
 * since it goes through `CALL-02` Direct Call, not through a Run). Both are
 * rendered as pill badges above the composer (`.composer-pill`), restyled
 * 2026-08-21 to match a reference screenshot's "Choose workspace ⌄ / Standard
 * mode ⌄" pill row — visual styling only, no functional change from the pill
 * shape itself.
 *
 * Draft persistence (2026-08-21): `message` is seeded from and written through to
 * `draft-store.ts`'s in-memory Map (fixed key `NEW_SESSION_DRAFT_KEY`, since only
 * one "new session" composer is ever mounted at a time), so navigating to an
 * existing Task and back doesn't silently drop whatever you'd started typing here.
 *
 * The Agent is created without `TASK-05`'s `initial_prompt`: verified against a real
 * `lens-core` instance, `initial_prompt` only seeds a `system`-role Context item and
 * does not start a Run (`AgentDetail.active_run` stayed `null`). The typed message is
 * instead sent via `AG-02` right after Agent creation, which does create a `user`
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
  onSessionSelected,
  onOpenSettingsTab,
  onOpenWorkspace
}: {
  readonly client: LensApiClient
  readonly onSessionSelected: (taskId: string) => void
  readonly onOpenSettingsTab: (tab: 'models') => void
  readonly onOpenWorkspace: () => void
}) {
  const phase = useStore(connectionStore, (state) => state.phase)
  const queryClient = useQueryClient()
  const [message, setMessageState] = useState(() => getDraft(NEW_SESSION_DRAFT_KEY))
  const setMessage = (value: string): void => {
    setMessageState(value)
    setDraft(NEW_SESSION_DRAFT_KEY, value)
  }
  const [selectedModel, setSelectedModel] = useState<string | null>(null)
  const { enterBehavior, defaultPermission, workspaceScopePath } = usePreferences()

  const configOptionsQuery = useQuery({
    queryKey: queryKeys.route(client.identity.clientId, 'CORE-15', {}, {}),
    queryFn: async ({ signal }) => client.request<ConfigOptions>({ route: requireRoute('CORE-15'), signal }),
    enabled: phase === 'synced',
    meta: { readRoute: '/api/v1/config/options' }
  })
  const taskListQuery = useTaskList(client)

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
      onPick: (item) => onSessionSelected(item.id)
    }
  ], [configOptionsQuery.data, taskListQuery.data, onSessionSelected])

  const slash = useSlashCommand({ message, setMessage, topCommands, categories })

  const create = useMutation({
    mutationFn: async (prompt: string): Promise<string> => {
      const taskResponse = await client.request<TaskSummary>({
        route: requireRoute('TASK-02'),
        body: { title: deriveTitle(prompt) }
      })
      const taskId = taskResponse.data.task_id

      let agentId: string
      try {
        const agentResponse = await client.request<AgentSummary>({
          route: requireRoute('TASK-05'),
          path: { task_id: taskId },
          body: { name: 'Agent', ...(selectedModel === null ? {} : { model_reference: selectedModel }) }
        })
        agentId = agentResponse.data.agent_id
      } catch (error) {
        throw new PartialSessionError(taskId, error)
      }

      try {
        await client.request({
          route: requireRoute('AG-02'),
          path: { agent_id: agentId },
          body: { text: prompt },
          idempotencyKey: crypto.randomUUID()
        })
      } catch (error) {
        throw new PartialSessionError(taskId, error)
      }

      return taskId
    },
    onSuccess: (taskId) => {
      setMessage('')
      setSelectedModel(null)
      void queryClient.invalidateQueries()
      onSessionSelected(taskId)
    },
    onError: (error) => {
      if (error instanceof PartialSessionError) {
        void queryClient.invalidateQueries()
        onSessionSelected(error.taskId)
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
  const disabled = phase !== 'synced' || create.isPending || trimmed.length === 0 || slash.isOpen

  const submit = (): void => {
    if (disabled) return
    create.mutate(trimmed)
  }

  return (
    <div className="session-landing">
      <div className="session-landing__mark">LF</div>
      <h1>
        Ask Lens Agent <span className="session-landing__badge">Preview</span>
      </h1>
      <p>Start a new task below. Type <code>/</code> for commands (model, provider, task).</p>
      <div className="composer-pills-row">
        <button type="button" className="composer-pill" onClick={onOpenWorkspace} title={workspaceScopePath.length > 0 ? `Workspace folder: ${workspaceScopePath}` : 'Browse the workspace'}>
          <FolderTree size={14} /> {workspaceScopePath.length > 0 ? workspaceLabel(workspaceScopePath) : 'Open Workspace'}
        </button>
        <label
          className="composer-pill composer-pill--select"
          title="Intended default policy for new tasks. Not yet applied: task Mode / policy preset selection is out of scope for this build."
        >
          <ShieldCheck size={14} />
          <select
            value={defaultPermission}
            onChange={(event) => setPreferences({ defaultPermission: event.target.value as DefaultPermission })}
          >
            {PERMISSION_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select>
          <ChevronDown size={14} className="composer-pill__chevron" />
        </label>
      </div>
      {selectedModel !== null && (
        <div className="composer-chip">
          <span>Model: <code>{selectedModel}</code></span>
          <button type="button" aria-label="Clear selected model" title="Clear selected model" onClick={() => setSelectedModel(null)}>
            <X size={13} />
          </button>
        </div>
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
          <textarea
            className="composer__input"
            placeholder={phase === 'synced' ? 'Send a message to start a task… (try /)' : 'Waiting for a synchronized connection…'}
            value={message}
            disabled={phase !== 'synced' || create.isPending}
            onChange={(event) => setMessage(event.target.value)}
            onKeyDown={(event) => {
              if (slash.onKeyDown(event)) return
              if (shouldSubmitOnEnter(event, enterBehavior)) {
                event.preventDefault()
                submit()
              }
            }}
          />
          <button
            type="button"
            className="composer__submit"
            aria-label="Start task"
            title="Start task"
            disabled={disabled}
            onClick={submit}
          >
            <ArrowUp size={18} />
          </button>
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

/** Shows the confirmed workspace folder's own name (last path segment), not the full path — the pill has limited width. */
function workspaceLabel(scopePath: string): string {
  const segments = scopePath.split('/')
  return segments[segments.length - 1] ?? scopePath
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
