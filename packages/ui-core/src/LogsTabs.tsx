import { connectionStore } from '@lens/domain'
import { Badge, Button, Tabs, UnstyledButton } from '@mantine/core'
import { RefreshCw, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { useStore } from 'zustand'
import { JsonView } from './JsonView.js'
import { EmptyState, MethodBadge, StatusBadge, type StatusTone } from './presentation.js'
import { ResizableSplit } from './ResizableSplit.js'

type LogsTab = 'requests' | 'events'

/**
 * Frontend diagnostic logs: HTTP/SSE request log and SSE event log. Both were already
 * being collected (`client.subscribeLogs` → `connectionStore.recordRequest` in
 * `apps/webui/src/main.tsx`, and `SyncController` → `connectionStore.recordEvent`) but
 * had no UI after the Phase 1 chat redesign replaced the old generic diagnostic
 * workbench. This restores a view for that existing data — it does not add any new
 * logging plumbing. Bounded to the same limits as before: 100 requests, 200 events
 * (see `packages/domain/src/store.ts`).
 *
 * Rendered as a Control Center → Advanced → Diagnostics → Logs view (see `App.tsx` `ADVANCED_GROUPS`)
 * rather than a modal — all secondary navigation now lives inside the Control Center
 * menu alongside Runtime and Settings entries.
 */
export function LogsTabs() {
  const [tab, setTab] = useState<LogsTab>('requests')
  return (
    <div className="logs-modal">
      <Tabs className="logs-modal__tabs" onChange={(value) => value !== null && setTab(value as LogsTab)} value={tab}>
        <Tabs.List>
          <Tabs.Tab value="requests">Requests</Tabs.Tab>
          <Tabs.Tab value="events">Events</Tabs.Tab>
        </Tabs.List>
      </Tabs>
      <div className="logs-modal__body">
        {tab === 'requests' ? <RequestLogTab /> : <EventLogTab />}
      </div>
    </div>
  )
}

function RequestLogTab() {
  const logs = useStore(connectionStore, (state) => state.requestLogs)
  const clear = useStore(connectionStore, (state) => state.clearLogs)
  const [selected, setSelected] = useState(0)
  const current = logs[selected]
  return (
    <>
      <div className="logs-modal__toolbar">
        <span>{logs.length} / 100</span>
        <Button disabled={logs.length === 0} leftSection={<Trash2 size={15} />} onClick={clear} variant="default">
          Clear
        </Button>
      </div>
      <ResizableSplit className="log-split" initialSize={320} maxSize={544} minSize={288} storageKey="logs-requests">
        <div className="log-list">
          {logs.length === 0 && <EmptyState>No requests recorded yet.</EmptyState>}
          {logs.map((log, index) => (
            <UnstyledButton
              key={log.id}
              type="button"
              className={index === selected ? 'log-row is-active' : 'log-row'}
              onClick={() => setSelected(index)}
            >
              <MethodBadge method={log.method} />
              <strong>{log.routeId}</strong>
              <StatusBadge tone={requestStateTone(log.state)}>{log.status ?? log.state}</StatusBadge>
              <time>{log.durationMs === null ? '—' : `${log.durationMs.toFixed(1)} ms`}</time>
            </UnstyledButton>
          ))}
        </div>
        <div className="request-inspector">
          {current === undefined ? <EmptyState>Select a request.</EmptyState> : (
            <>
              <div className="request-inspector__meta"><code>{current.method} {current.path}</code><span>{current.startedAt}</span></div>
              <JsonView value={current.request} label="Request" />
              {current.error !== null && <JsonView value={current.error} label="Error" />}
              {current.response !== null && <JsonView value={current.response} label="Response" />}
            </>
          )}
        </div>
      </ResizableSplit>
    </>
  )
}

function EventLogTab() {
  const events = useStore(connectionStore, (state) => state.events)
  const [selected, setSelected] = useState(0)
  const current = events[selected]
  return (
    <>
      <div className="logs-modal__toolbar">
        <span>{events.length} / 200</span>
        <span className="settings-note"><RefreshCw size={12} /> Live — updates as SSE events arrive</span>
      </div>
      <ResizableSplit className="log-split" initialSize={320} maxSize={544} minSize={288} storageKey="logs-events">
        <div className="log-list">
          {events.length === 0 && <EmptyState>No SSE events received yet.</EmptyState>}
          {events.map((event, index) => (
            <UnstyledButton
              key={`${event.subscription_id}:${event.sequence}`}
              type="button"
              className={index === selected ? 'log-row is-active' : 'log-row'}
              onClick={() => setSelected(index)}
            >
              <Badge color={event.kind === 'attention.required' ? 'yellow' : 'blue'} size="sm" variant="light">{event.kind}</Badge>
              <strong>
                {event.kind === 'runtime.notice' || event.kind === 'attention.required' ? event.code : `revision ${event.state_revision}`}
              </strong>
              <code>#{event.sequence}</code>
              <time>{new Date(event.occurred_at).toLocaleTimeString()}</time>
            </UnstyledButton>
          ))}
        </div>
        <JsonView value={current} label="Event detail" />
      </ResizableSplit>
    </>
  )
}

function requestStateTone(state: string): StatusTone {
  if (state === 'success') return 'success'
  if (state === 'pending') return 'warning'
  if (state === 'error' || state === 'cancelled') return 'danger'
  return 'neutral'
}
