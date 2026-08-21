import type { LensApiClient } from '@lens/api-client'
import { Bot, Braces } from 'lucide-react'
import { useState } from 'react'
import { AgentsPanel } from './AgentsPanel.js'
import { ContextPanel } from './ContextPanel.js'

type SidePanelTab = 'context' | 'agents'

/**
 * Right-side panel next to `ChatView` in a selected session (2026-08-18, moved back
 * out of Settings per user request — Context/Agents used to live in
 * `SettingsModal.tsx` §6.6, but that made them feel disconnected from the
 * conversation they describe; showing them directly next to the Chat, scoped to
 * whichever session is open, is more direct).
 *
 * - "Context" shows `ContextPanel` for `activeAgentId` — the Agent `ChatView` is
 *   currently showing (which can be a Subagent if the user picked one via
 *   `/agent`), not always the session's Root Agent.
 * - "Agents" shows `AgentsPanel` for the whole Task (`taskId`) — the full
 *   Root/Subagent tree, independent of which one Chat currently has active.
 */
export function SessionSidePanel({
  client,
  taskId,
  activeAgentId
}: {
  readonly client: LensApiClient
  readonly taskId: string
  readonly activeAgentId: string | null
}) {
  const [tab, setTab] = useState<SidePanelTab>('context')
  return (
    <aside className="session-side-panel">
      <div className="settings-subtabs">
        <button
          type="button"
          className={tab === 'context' ? 'settings-subtabs__item is-active' : 'settings-subtabs__item'}
          onClick={() => setTab('context')}
        >
          <Braces size={14} /> Context
        </button>
        <button
          type="button"
          className={tab === 'agents' ? 'settings-subtabs__item is-active' : 'settings-subtabs__item'}
          onClick={() => setTab('agents')}
        >
          <Bot size={14} /> Agents
        </button>
      </div>
      <div className="session-side-panel__body">
        {tab === 'context' && (
          activeAgentId === null
            ? <div className="empty-state">This task does not have a Root Agent yet.</div>
            : <ContextPanel client={client} agentId={activeAgentId} />
        )}
        {tab === 'agents' && <AgentsPanel client={client} taskId={taskId} />}
      </div>
    </aside>
  )
}
