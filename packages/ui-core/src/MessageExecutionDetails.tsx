import { requireRoute, type LensApiClient } from '@lens/api-client'
import { normalizeError } from './operation-errors.js'
import type { CallSummary, MessageDocument, Page, StepOutputSnapshot, WireRecord } from '@lens/contracts-types'
import { navigation, queryKeys } from '@lens/domain'
import { Button } from '@mantine/core'
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { ErrorDetail } from './RouteRunner.js'
import { RecoveryGuidance } from './recovery-guidance.js'
import { message, useMessages } from './messages.js'

/** Only the persisted source step is a reliable link; the Agent's current model is not history. */
export function messageSourceStep(message: MessageDocument): string | null {
  const metadata = object(message.metadata)
  return typeof metadata?.source_step_id === 'string' && metadata.source_step_id.length > 0 ? metadata.source_step_id : null
}

export function MessageExecutionDetails({ client, stepId, streaming = false }: {
  readonly client: LensApiClient
  readonly stepId: string | null
  readonly streaming?: boolean
}) {
  const [open, setOpen] = useState(false)
  return <details className="message-execution" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>Request details</summary>
    {open && (stepId === null
      ? <p>The source step was not recorded for this message. Model, tools and context changes are unknown.</p>
      : <StepDetails client={client} stepId={stepId} streaming={streaming} />)}
  </details>
}

function StepDetails({ client, stepId, streaming }: { readonly client: LensApiClient; readonly stepId: string; readonly streaming: boolean }) {
  const path = { step_id: stepId }, page = { limit: 100 }
  const attempts = useQuery({
    queryKey: queryKeys.route(client.scopeKey, 'HIST-04', path, page),
    queryFn: async ({ signal }) => client.request<Page<WireRecord>>({ route: requireRoute('HIST-04'), path, query: page, signal }),
    meta: { readRoute: `/api/v1/steps/${stepId}/model-attempts` },
    refetchInterval: streaming ? 1500 : false
  })
  const calls = useQuery({
    queryKey: queryKeys.route(client.scopeKey, 'HIST-06', path, page),
    queryFn: async ({ signal }) => client.request<Page<CallSummary>>({ route: requireRoute('HIST-06'), path, query: page, signal }),
    meta: { readRoute: `/api/v1/steps/${stepId}/calls` },
    refetchInterval: streaming ? 1500 : false
  })
  const tools = calls.data?.data.items ?? []
  const files = tools.filter(call => ['edit_file', 'patch_file', 'revert_call'].includes(call.capability_id ?? ''))
  const output = useQuery({
    queryKey: queryKeys.route(client.scopeKey, 'CORE-04', path, {}),
    queryFn: async ({ signal }) => client.request<StepOutputSnapshot & { readonly results?: readonly WireRecord[] }>({ route: requireRoute('CORE-04'), path, signal }),
    meta: { readRoute: `/api/v1/steps/${stepId}/output` },
    enabled: files.length > 0,
    refetchInterval: streaming ? 1500 : false
  })
  const models = attempts.data?.data.items.filter(item => item.kind === 'agent') ?? []
  const compactions = attempts.data?.data.items.filter(item => item.kind === 'compaction') ?? []
  const results = new Map((output.data?.data.results ?? []).flatMap(result => typeof result.call_id === 'string' ? [[result.call_id, result] as const] : []))
  const projections = models.flatMap(item => {
    const preparation = object(item.preparation)
    return Array.isArray(preparation?.projection_decisions) ? preparation.projection_decisions.flatMap(decision => {
      const value = object(decision)
      return value === null ? [] : [value]
    }) : []
  })
  const projectionsKnown = models.length > 0 && models.every(item => Array.isArray(object(item.preparation)?.projection_decisions))

  return <div className="message-execution__body">
    <p>These records cover the source step, which may contain multiple responses or retries.</p>
    <h4>Model attempts</h4>
    {attempts.isPending && <p role="status">Loading attempts…</p>}
    {attempts.error !== null && <ErrorDetail error={normalizeError(attempts.error)} />}
    {attempts.data !== undefined && attempts.error === null && (models.length === 0
      ? <p>No model attempt is recorded on this page.</p>
      : <ul>{models.map((item, index) => <li key={text(item.attempt_id) ?? text(item.id) ?? index}>
        <strong>{text(item.model) ?? 'Model unknown'}</strong> · {attemptStatus(item)}
        {text(item.error_code) !== null && <> · {text(item.error_code)}<RecoveryGuidance code={text(item.error_code)} /></>}
        <ServiceTier attempt={item} />
        <RequestSnapshotStatus attempt={item} />
        <PromptSources attempt={item} />
      </li>)}</ul>)}
    {attempts.data?.data.next_cursor != null && <p>More attempts are available in the trace.</p>}
    <h4>Context and compaction</h4>
    {attempts.data === undefined || attempts.error !== null ? <p>Context changes are unknown.</p> : <>
      {projections.length > 0 ? <ul>{projections.map((item, index) => <li key={index}>
        {text(item.stage) ?? 'Projection'}: {number(item.sourceTokens)} → {number(item.projectedTokens)} estimated tokens
      </li>)}</ul> : <p>{projectionsKnown ? 'No projection changes are recorded for these model attempts.' : 'Projection changes are unknown.'}</p>}
      {compactions.length > 0
        ? <ul>{compactions.map((item, index) => <li key={text(item.attempt_id) ?? text(item.id) ?? index}>Compaction attempt: {attemptStatus(item)}<RequestSnapshotStatus attempt={item} /><PromptSources attempt={item} /></li>)}</ul>
        : <p>No step-linked compaction attempt is recorded on this page.</p>}
    </>}
    <h4>Tools and file operations</h4>
    {calls.isPending && <p role="status">Loading tool activity…</p>}
    {calls.error !== null && <ErrorDetail error={normalizeError(calls.error)} />}
    {calls.data !== undefined && calls.error === null && (tools.length === 0
      ? <p>No Calls are recorded on this page.</p>
      : <ul>{tools.map(call => <li key={call.call_id}>
        <strong>{call.requested_capability ?? call.capability_id ?? 'Tool unknown'}</strong> · {call.outcome_unknown ? 'Outcome unknown' : call.outcome ?? call.state ?? 'Status unknown'}
        {typeof call.policy_value === 'string' && <> · Policy: {call.policy_value}</>}
        {typeof call.auto_review_passed === 'boolean' && <> · Review: {call.auto_review_passed ? 'passed' : 'not passed'}</>}
        {typeof call.error_code === 'string' && <> · {call.error_code}<RecoveryGuidance code={call.error_code} /></>}
      </li>)}</ul>)}
    {calls.data !== undefined && calls.error === null && <>
      <p>File operations in loaded Calls: {files.length}. Terminal commands and other external effects are not included.</p>
      {files.length > 0 && (output.isPending ? <p role="status">Loading file results…</p>
        : output.error !== null ? <ErrorDetail error={normalizeError(output.error)} />
          : <ul>{files.map(call => {
            const result = results.get(call.call_id)
            const content = object(result?.content)
            const change = object(content?.structured_content)
            const path = text(change?.path)
            const confirmed = call.state === 'TERMINAL' && call.outcome === 'success' && call.outcome_unknown === false && result?.outcome === 'success'
            const changed = confirmed ? change?.changed : null
            return <li key={call.call_id}>{call.capability_id}: {path ?? 'Path not reported'} · {changed === true ? 'changed' : changed === false ? 'unchanged' : 'change status unknown'}</li>
          })}</ul>)}
    </>}
    {calls.data?.data.next_cursor != null && <p>More Calls are available in the trace.</p>}
    <div className="message-execution__links">
      <Button size="compact-xs" variant="subtle" onClick={() => navigation().setTab('trace')}>View session trace</Button>
      <Button size="compact-xs" variant="subtle" onClick={() => navigation().setTab('context')}>View context</Button>
      <Button size="compact-xs" variant="subtle" onClick={() => navigation().setTab('calls')}>View calls</Button>
    </div>
  </div>
}

function ServiceTier({ attempt }: { readonly attempt: WireRecord }) {
  const t = useMessages()
  const requested = text(object(attempt.preparation)?.requested_service_tier)
  const reported = text(object(attempt.observation)?.service_tier)
  if (requested === null && reported === null) return null
  return <p>{message(t.tierReport, { requested: requested ?? t.projectTier, reported: reported ?? t.tierUnknown })}</p>
}

function RequestSnapshotStatus({ attempt }: { readonly attempt: WireRecord }) {
  if (attempt.request_snapshot_state !== 'pruned') return null
  const date = text(attempt.request_snapshot_pruned_at)
  return <p>Request snapshot removed by retention policy{date === null ? '' : ` on ${date}`}.</p>
}

function PromptSources({ attempt }: { readonly attempt: WireRecord }) {
  const sources = object(object(attempt.preparation)?.prompt_sources)
  if (sources?.version !== 1 || !Array.isArray(sources.entries)) return <p>Prompt sources: not recorded for this attempt.</p>
  const entries = sources.entries.flatMap(entry => {
    const value = object(entry)
    return value === null ? [] : [value]
  })
  return <details><summary>Prompt sources in compiled request ({entries.length})</summary>
    <ul>{entries.map((entry, index) => <li key={index}>
      {text(entry.category) ?? 'Unknown source'} · {text(entry.layer) ?? 'Unknown layer'}
      {text(entry.capability_id) !== null && <> · {text(entry.capability_id)}</>}
      {text(entry.profile_id) !== null && <> · {text(entry.profile_id)}</>}
      {text(entry.source_version) !== null && <> · {text(entry.source_version)}</>}
      {text(entry.request_role) !== null && <> · {text(entry.request_role)}</>}
      {text(entry.content_digest) !== null && <> · <code>{text(entry.content_digest)}</code></>}
    </li>)}</ul>
  </details>
}

function object(value: unknown): Readonly<Record<string, unknown>> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Readonly<Record<string, unknown>> : null
}
function text(value: unknown): string | null { return typeof value === 'string' && value.length > 0 ? value : null }
function number(value: unknown): string { return typeof value === 'number' && Number.isFinite(value) ? value.toLocaleString() : 'unknown' }
function attemptStatus(item: WireRecord): string {
  return text(item.outcome) ?? text(item.state) ?? 'Status unknown'
}
