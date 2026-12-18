import { requireRoute, type LensApiClient } from '@lens/api-client'
import type { AgentPlan, AgentPlanItem } from '@lens/contracts-types'
import { queryKeys } from '@lens/domain'
import { useQuery } from '@tanstack/react-query'
import { Ban, Check, Circle, CircleDashed, CircleX, Clock, LoaderCircle } from 'lucide-react'
import { Disclosure } from './presentation.js'
import { message, useMessages } from './messages.js'

/**
 * The Agent's todo checklist, rendered as a turn in the conversation.
 *
 * The `todo` Capability was the one signal an Agent emitted about its own progress and nothing rendered it:
 * there was no Route to read it, and the Call that wrote it showed in the timeline as a capability name with
 * no content. So an Agent working for ten steps looked identical to one that had stalled.
 *
 * Shown here rather than as a seventh Session tab because the tab set is fixed at six by
 * `webui-implementation.md`, and because progress belongs beside the conversation it describes rather than
 * behind a tab the reader has to know to open.
 *
 * Rendered in the message flow rather than as a banner above it. Pinned at the top of the view it read as
 * chrome -- a fixed header describing the session -- when it is the Agent saying what it is doing, and it
 * belongs in sequence under the Agent's own output where a reader is already looking.
 *
 * Named for the Capability the reader sees in the timeline (`todo`), while the Route, the types and these
 * class names follow the Server's entity, which is still `agent_plan`. The Server is inconsistent about the
 * two words; the user-facing label follows what is visible to the user.
 *
 * Renders nothing at all when the list is empty. Most work does not warrant one, and an empty block in every
 * conversation would cost more attention than it returns.
 */
export function AgentPlanPanel({ agentId, client, enabled, running }: {
  readonly agentId: string
  readonly client: LensApiClient
  readonly enabled: boolean
  /**
   * Whether a Run is working right now, which is what separates a step in progress from one abandoned.
   *
   * The list is only as current as the Agent's last `todo` call, and an Agent that writes one once and never
   * revises it leaves an item marked `in_progress` forever. Without knowing whether anything is still
   * running, that is indistinguishable from a hang -- and it read as one: a list stuck at `0/3` while the
   * Agent was twenty steps deep and working normally.
   */
  readonly running: boolean
}) {
  const query = useQuery({
    queryKey: queryKeys.route(client.scopeKey, 'AG-09', { agent_id: agentId }, {}),
    queryFn: async ({ signal }) => client.request<AgentPlan>({ route: requireRoute('AG-09'), path: { agent_id: agentId }, signal }),
    enabled,
    // Names the Route the SSE controller invalidates on, so a list written mid-run appears without a poll.
    meta: { readRoute: `/api/v1/agents/${agentId}/plan` }
  })
  const t = useMessages()
  const items = query.data?.data.items ?? []
  if (items.length === 0) return null

  const done = items.filter((item) => item.status === 'completed').length
  const active = items.find((item) => item.status === 'in_progress') ?? null
  const progress = message(t.todoProgress, { done: String(done), total: String(items.length) })
  return (
      // Carries the assistant message classes so it sits on the same side, at the same width, with the same
      // surface as the Agent's prose. Labelled "Todo" rather than "Assistant": the alignment already says who
      // is speaking, a second "ASSISTANT" heading under the real one reads as a duplicate message, and "Todo"
      // is the word the reader already sees on the Call that wrote it.
      <section className="chat-message chat-message--assistant agent-plan" aria-label="Agent todo">
        <span className="chat-message__role">Todo</span>
        <Disclosure
          // Open while a step is in flight and collapsed once nothing is running, so an active list is
          // visible without a click and a finished one stops taking space.
          defaultOpen={active !== null}
          // The heading already says "Todo", so the summary leads with the count. The in-flight step is named
          // because it is the one thing worth reading while collapsed.
        label={[progress, active?.step, active && !running ? t.todoStopped : null].filter(Boolean).join(' · ')}
      >
        <ol className="agent-plan__items">
          {items.map((item, index) => (
            <li className={`agent-plan__item agent-plan__item--${item.status ?? 'unknown'}`} key={`${index}-${item.step}`}>
              <PlanIcon running={running} status={item.status} />
              <span>{item.step}</span>
              {item.explanation !== undefined && item.explanation.length > 0 && <small>{item.explanation}</small>}
            </li>
          ))}
        </ol>
      </Disclosure>
    </section>
  )
}

/**
 * A status an older plan may not carry reads as pending rather than as an error: the item still exists and
 * still describes work, and refusing to draw it would hide the plan over a missing field.
 *
 * The in-progress mark only spins while a Run is working. A spinner that turns forever after everything
 * stopped claims progress that is not happening, and a static one during real work claims the opposite --
 * which is exactly how a healthy twenty-step Run came to look stuck.
 */
function PlanIcon({ running, status }: { readonly running: boolean; readonly status: AgentPlanItem['status'] }) {
  const t = useMessages()
  if (status === 'blocked') return <Ban aria-label="blocked" size={14} />
  if (status === 'cancelled') return <CircleX aria-label="cancelled" size={14} />
  if (status === 'defered') return <Clock aria-label="deferred" size={14} />
  if (status === 'completed') return <Check aria-label="completed" size={14} />
  if (status === 'in_progress') {
    return running
      ? <LoaderCircle aria-label="in progress" className="agent-plan__spinner" size={14} />
      : <CircleDashed aria-label={t.todoStopped} size={14} />
  }
  return <Circle aria-label="pending" size={14} />
}
