import { ROUTE_BY_ID, type LensApiClient } from '@lens/api-client'
import type { SideQuestion, SideQuestionList } from '@lens/contracts-types'
import { queryKeys } from '@lens/domain'
import { ActionIcon, Badge, Button, Tooltip } from '@mantine/core'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { MessageSquarePlus, X } from 'lucide-react'
import { useRef } from 'react'
import { Markdown } from './Markdown.js'
import { normalizeError } from './OperationsPrimitives.js'
import { ErrorDetail } from './RouteRunner.js'

export function SideQuestions({ client, agentId, enabled }: { readonly client: LensApiClient; readonly agentId: string; readonly enabled: boolean }) {
  const queries = useQueryClient()
  const keys = useRef(new Map<string, string>())
  const path = { agent_id: agentId }
  const questions = useQuery({
    queryKey: queryKeys.route(client.scopeKey, 'SIDE-01', path, {}),
    queryFn: async ({ signal }) => client.request<SideQuestionList>({ route: route('SIDE-01'), path, signal }),
    enabled,
    refetchInterval: query => query.state.data?.data.items.some(item => item.state !== 'TERMINAL') === true ? 2000 : false,
    meta: { readRoute: `/api/v1/agents/${agentId}/side-questions` }
  })
  const include = useMutation({
    mutationFn: async (item: SideQuestion) => {
      const key = keys.current.get(item.agent_id) ?? crypto.randomUUID()
      keys.current.set(item.agent_id, key)
      return client.request({ route: route('SIDE-03'), path: { ...path, side_agent_id: item.agent_id }, body: {}, idempotencyKey: key })
    },
    onSuccess: (_response, item) => { keys.current.delete(item.agent_id); void queries.invalidateQueries() }
  })
  const cancel = useMutation({
    mutationFn: async (item: SideQuestion) => client.request({ route: route('AG-03'), path: { agent_id: item.agent_id }, body: {} }),
    onSuccess: () => void queries.invalidateQueries()
  })
  const items = questions.data?.data.items ?? []

  if (!enabled) return null
  return (
    <>
      {questions.error !== null && <ErrorDetail error={normalizeError(questions.error)} />}
      {items.length > 0 && (
        <section className="side-questions" aria-label="Side questions">
          {items.map(item => (
            <article className="side-question" key={item.agent_id}>
              <header>
                <strong>Side question</strong>
                <Badge size="sm" variant="light">{item.state === 'TERMINAL' ? item.outcome ?? 'finished' : item.state.toLowerCase()}</Badge>
                {item.state !== 'TERMINAL' && (
                  <Tooltip label="Cancel side question">
                    <ActionIcon aria-label="Cancel side question" disabled={cancel.isPending} onClick={() => cancel.mutate(item)} size="sm" variant="subtle"><X size={15} /></ActionIcon>
                  </Tooltip>
                )}
              </header>
              <p className="side-question__prompt">{item.question}</p>
              {item.answer !== null && item.answer.length > 0 && <Markdown source={item.answer} />}
              {item.error_code !== null && <p className="settings-note">{item.error_code}</p>}
              {item.state === 'TERMINAL' && item.outcome === 'success' && item.answer !== null && item.answer.length > 0 && (
                <Button leftSection={<MessageSquarePlus size={14} />} disabled={include.isPending} onClick={() => include.mutate(item)} size="compact-xs" variant="subtle">
                  Include in conversation
                </Button>
              )}
            </article>
          ))}
          {questions.data?.data.truncated === true && <p className="settings-note">Only the latest 50 side questions are shown.</p>}
        </section>
      )}
      {include.error !== null && <ErrorDetail error={normalizeError(include.error)} />}
      {cancel.error !== null && <ErrorDetail error={normalizeError(cancel.error)} />}
    </>
  )
}

function route(id: string) {
  const value = ROUTE_BY_ID.get(id)
  if (value === undefined) throw new Error(`Missing ${id} Route Catalog entry.`)
  return value
}
