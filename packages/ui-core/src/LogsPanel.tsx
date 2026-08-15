import { connectionStore } from '@lens/domain'
import { RefreshCw, ScrollText, Trash2, X } from 'lucide-react'
import { useState } from 'react'
import { useStore } from 'zustand'
import { JsonView } from './JsonView.js'

type LogsTab = 'requests' | 'events'

/**
 * Frontend diagnostic logs: HTTP/SSE request log and SSE event log. Both were already
 * being collected (`client.subscribeLogs` → `connectionStore.recordRequest` in
 * `apps/webui/src/main.tsx`, and `SyncController` → `connectionStore.recordEvent`) but
 * had no UI after the Phase 1 chat redesign replaced the old generic diagnostic
 * workbench. This restores a view for that existing data — it does not add any new
 * logging plumbing. Bounded to the same limits as before: 100 requests, 200 events
 * (see `packages/domain/src/store.ts`).
 */
export function LogsPanel({ onClose }: { readonly onClose: () => void }) {
  const [tab, setTab] = useState<LogsTab>('requests')
  return (
    <div className="settings-overlay" role="presentation" onClick={onClose}>
      <div className="settings-modal logs-modal" role="dialog" aria-modal="true" aria-label="Logs" onClick={(event) => event.stopPropagation()}>
        <header className="settings-modal__header">
          <h2><ScrollText size={17} /> Logs</h2>
          <button className="icon-button" type="button" aria-label="Close logs" title="Close logs" onClick={onClose}>
            <X size={17} />
          </button>
        </header>
        <div className="logs-modal__tabs settings-subtabs">
          <button
            type="button"
            className={tab === 'requests' ? 'settings-subtabs__item is-active' : 'settings-subtabs__item'}
            onClick={() => setTab('requests')}
          >
            Requests
          </button>
          <button
            type="button"
            className={tab === 'events' ? 'settings-subtabs__item is-active' : 'settings-subtabs__item'}
            onClick={() => setTab('events')}
          >
            Events
          </button>
        </div>
        <div className="logs-modal__body">
          {tab === 'requests' ? <RequestLogTab /> : <EventLogTab />}
        </div>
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
        <button type="button" className="button" disabled={logs.length === 0} onClick={clear}>
          <Trash2 size={15} /> Clear
        </button>
      </div>
      <div className="log-split">
        <div className="log-list">
          {logs.length === 0 && <div className="empty-state">No requests recorded yet.</div>}
          {logs.map((log, index) => (
            <button
              key={log.id}
              type="button"
              className={index === selected ? 'log-row is-active' : 'log-row'}
              onClick={() => setSelected(index)}
            >
              <span className={`method method--${log.method.toLowerCase()}`}>{log.method}</span>
              <strong>{log.routeId}</strong>
              <span className={`request-state request-state--${log.state}`}>{log.status ?? log.state}</span>
              <time>{log.durationMs === null ? '—' : `${log.durationMs.toFixed(1)} ms`}</time>
            </button>
          ))}
        </div>
        <div className="request-inspector">
          {current === undefined ? <div className="empty-state">Select a request.</div> : (
            <>
              <div className="request-inspector__meta"><code>{current.method} {current.path}</code><span>{current.startedAt}</span></div>
              <JsonView value={current.request} label="Request" />
              {current.error !== null && <JsonView value={current.error} label="Error" />}
              {current.response !== null && <JsonView value={current.response} label="Response" />}
            </>
          )}
        </div>
      </div>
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
      <div className="log-split">
        <div className="log-list">
          {events.length === 0 && <div className="empty-state">No SSE events received yet.</div>}
          {events.map((event, index) => (
            <button
              key={`${event.subscription_id}:${event.sequence}`}
              type="button"
              className={index === selected ? 'log-row is-active' : 'log-row'}
              onClick={() => setSelected(index)}
            >
              <span className={`event-kind event-kind--${event.kind.replace('.', '-')}`}>{event.kind}</span>
              <strong>
                {event.kind === 'runtime.notice' || event.kind === 'attention.required' ? event.code : `revision ${event.state_revision}`}
              </strong>
              <code>#{event.sequence}</code>
              <time>{new Date(event.occurred_at).toLocaleTimeString()}</time>
            </button>
          ))}
        </div>
        <JsonView value={current} label="Event detail" />
      </div>
    </>
  )
}
