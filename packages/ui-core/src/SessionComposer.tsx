import { LensApiError, ROUTE_BY_ID, type LensApiClient, type RouteDefinition } from '@lens/api-client'
import type { AgentSummary, TaskSummary } from '@lens/contracts-types'
import { connectionStore } from '@lens/domain'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ArrowUp } from 'lucide-react'
import { useState } from 'react'
import { useStore } from 'zustand'
import { shouldSubmitOnEnter, usePreferences } from './local-preferences.js'
import { ErrorDetail } from './RouteRunner.js'

/**
 * Raised once `TASK-02` (Task create) has already succeeded, whether the failure that
 * follows is `TASK-05` (Root Agent create) or `AG-02` (send the opening message). The
 * Task (and possibly the Agent) already exist at this point, so the caller still
 * navigates to it instead of leaving the user on a dead landing screen.
 */
class PartialSessionError extends Error {
  constructor(readonly taskId: string, override readonly cause: unknown) {
    super('The session was created, but a follow-up step failed.')
  }
}

/**
 * Landing / session-creation composer (Phase 2 of the redesign).
 *
 * Per `docs/design/webui-chat-redesign-plan.md` §2, the Workspace selector and the
 * Mode (Standard/Code/Minimal/Creator) selector are intentionally not implemented in
 * v1 — creating a session always uses a single implicit Task per session and the
 * backend's default `roles.agent` policy preset (no `policy_preset` is sent).
 *
 * The Agent is created without `TASK-05`'s `initial_prompt`: verified against a real
 * `lens-core` instance, `initial_prompt` only seeds a `system`-role Context item and
 * does not start a Run (`AgentDetail.active_run` stayed `null`). The typed message is
 * instead sent via `AG-02` right after Agent creation, which does create a `user`
 * Message and kick the Agent — this is what actually produces an assistant reply in
 * the Phase 3 `ChatView` for the first turn.
 */
export function SessionComposer({
  client,
  onCreated
}: {
  readonly client: LensApiClient
  readonly onCreated: (taskId: string) => void
}) {
  const phase = useStore(connectionStore, (state) => state.phase)
  const queryClient = useQueryClient()
  const [message, setMessage] = useState('')
  const { enterBehavior } = usePreferences()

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
          body: { name: 'Agent' }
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
      void queryClient.invalidateQueries()
      onCreated(taskId)
    },
    onError: (error) => {
      if (error instanceof PartialSessionError) {
        void queryClient.invalidateQueries()
        onCreated(error.taskId)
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
  const disabled = phase !== 'synced' || create.isPending || trimmed.length === 0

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
      <p>Start a new session below. Session creation always uses the backend&apos;s default agent role.</p>
      <div className="composer">
        <textarea
          className="composer__input"
          placeholder={phase === 'synced' ? 'Send a message to start a session…' : 'Waiting for a synchronized connection…'}
          value={message}
          disabled={phase !== 'synced' || create.isPending}
          onChange={(event) => setMessage(event.target.value)}
          onKeyDown={(event) => {
            if (shouldSubmitOnEnter(event, enterBehavior)) {
              event.preventDefault()
              submit()
            }
          }}
        />
        <button
          type="button"
          className="composer__submit"
          aria-label="Start session"
          title="Start session"
          disabled={disabled}
          onClick={submit}
        >
          <ArrowUp size={18} />
        </button>
      </div>
      {submitError !== null && <ErrorDetail error={submitError} />}
    </div>
  )
}

function deriveTitle(prompt: string): string {
  const collapsed = prompt.replace(/\s+/gu, ' ').trim()
  if (collapsed.length === 0) return 'New session'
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
