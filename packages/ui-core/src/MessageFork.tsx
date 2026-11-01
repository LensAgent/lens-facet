import { LensApiError, ROUTE_BY_ID, type LensApiClient } from '@lens/api-client'
import type { AgentDetail, AgentSummary, ContextItemDetail, ContextItemSummary } from '@lens/contracts-types'
import { navigation } from '@lens/domain'
import { ActionIcon, Button, Modal, TextInput, Tooltip } from '@mantine/core'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { GitFork } from 'lucide-react'
import { useRef, useState, type FormEvent } from 'react'
import { ErrorDetail } from './RouteRunner.js'

export function MessageFork({ client, agent, item }: {
  readonly client: LensApiClient
  readonly agent: AgentSummary
  readonly item: ContextItemSummary
}) {
  const queryClient = useQueryClient()
  const [open, setOpen] = useState(false)
  const [name, setName] = useState(`${agent.name} fork`)
  const submitting = useRef(false)
  const mutation = useMutation({
    mutationFn: async (forkName: string) => {
      const selection = navigation()
      const scope = client.scopeKey
      const current = () => {
        const nav = navigation()
        return client.scopeKey === scope && client.projectId === agent.project_id && nav.surface === 'task'
          && nav.projectId === agent.project_id && nav.taskId === agent.task_id
          && nav.sessionId === agent.aggregate_session_id && nav.agentId === selection.agentId
      }
      if (!current()) throw new LensApiError({ code: 'FORK_SOURCE_CHANGED', message: 'The selected Session or Agent changed.' })
      const path = { agent_id: agent.agent_id }
      const revision = (await client.request<AgentDetail>({ route: route('AG-01'), path })).data?.session?.context_revision
      if (typeof revision !== 'number' || !Number.isSafeInteger(revision) || revision < 0) throw new LensApiError({ code: 'CLIENT_RESPONSE_INVALID', message: 'The current Context revision is unavailable.' })
      if (!current()) throw new LensApiError({ code: 'FORK_SOURCE_CHANGED', message: 'The selected Session or Agent changed.' })
      const boundary = (await client.request<ContextItemDetail>({ route: route('CORE-01'), path: { context_item_id: item.context_item_id } })).data
      if (!current() || boundary.agent_id !== agent.agent_id || boundary.source_id !== item.source_id
        || boundary.turn_group_id !== item.turn_group_id || boundary.turn_group_state !== 'COMPLETE'
        || boundary.turn_group_locked !== false || boundary.visible !== true) {
        throw new LensApiError({ code: 'FORK_SOURCE_CHANGED', message: 'The selected turn is no longer an available Fork boundary.' })
      }
      let response: unknown
      try {
        response = (await client.request<unknown>({
          route: route('CTX-14'), path,
          body: { through_turn_group_id: item.turn_group_id, expected_context_revision: revision, name: forkName }
        })).data
      } catch (error) {
        if (error instanceof LensApiError && (['CLIENT_TIMEOUT', 'CLIENT_TRANSPORT_ERROR', 'CLIENT_CANCELLED'].includes(error.code)
          || (error.code === 'CLIENT_RESPONSE_INVALID' && (error.httpStatus === null || (error.httpStatus >= 200 && error.httpStatus < 300)))
          || (error.httpStatus !== null && error.httpStatus >= 500))) throw unknownOutcome(error)
        throw error
      }
      if (typeof response !== 'object' || response === null || Array.isArray(response)) throw unknownOutcome()
      const fork = response as AgentSummary
      if (fork.project_id !== agent.project_id || fork.task_id !== agent.task_id
        || typeof fork.aggregate_session_id !== 'string' || fork.aggregate_session_id.length === 0
        || typeof fork.agent_id !== 'string' || fork.agent_id.length === 0) {
        throw unknownOutcome()
      }
      return { fork, current }
    },
    onSuccess: async ({ fork, current }) => {
      await queryClient.invalidateQueries()
      if (!current()) return
      navigation().openTask(fork.project_id, fork.task_id, fork.aggregate_session_id)
      navigation().selectAgent(fork.agent_id)
      setOpen(false)
    },
    onError: () => { void queryClient.invalidateQueries() },
    onSettled: () => { submitting.current = false }
  })
  if (item.turn_group_state !== 'COMPLETE' || item.turn_group_locked !== false || !item.visible) return null

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (submitting.current || name.trim().length === 0) return
    submitting.current = true
    mutation.mutate(name.trim())
  }
  const error = mutation.error instanceof LensApiError ? mutation.error
    : mutation.error === null ? null : new LensApiError({ message: mutation.error.message })
  return <>
    <Tooltip label="Fork through this turn">
      <ActionIcon aria-label="Fork through this turn" size="sm" variant="subtle" onClick={() => { mutation.reset(); setOpen(true) }}>
        <GitFork size={15} />
      </ActionIcon>
    </Tooltip>
    <Modal opened={open} onClose={() => { if (!mutation.isPending) setOpen(false) }} title="Fork through this turn">
      <form onSubmit={submit} className="message-fork__form">
        <p>The entire turn is included. The new Agent shares this Project's workspaces; no Git branch is created.</p>
        <TextInput label="Name" value={name} onChange={event => setName(event.currentTarget.value)} required />
        {error !== null && <ErrorDetail error={error} />}
        <div className="message-fork__actions">
          <Button variant="default" onClick={() => setOpen(false)} disabled={mutation.isPending}>Cancel</Button>
          <Button type="submit" loading={mutation.isPending} disabled={name.trim().length === 0}>Create fork</Button>
        </div>
      </form>
    </Modal>
  </>
}

function route(id: string) {
  const value = ROUTE_BY_ID.get(id)
  if (value === undefined) throw new Error(`Missing ${id} Route Catalog entry.`)
  return value
}

function unknownOutcome(cause?: unknown): LensApiError {
  return new LensApiError({ code: 'FORK_OUTCOME_UNKNOWN',
    message: 'A Fork may have been created. Check the Session tree or Agents before trying again.', cause })
}
