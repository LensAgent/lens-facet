import { requireRoute, type LensApiClient } from '@lens/api-client'
import type { CallDetail, CallSummary } from '@lens/contracts-types'
import { Badge, Button, Textarea } from '@mantine/core'
import { useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { useDirectCall } from './direct-call.js'

interface Output {
  readonly session_id: string
  readonly cursor: string
  readonly running: boolean
  readonly stdin_open: boolean
  readonly stdout: string
  readonly stderr: string
  readonly stdout_truncated: boolean
  readonly stderr_truncated: boolean
  readonly has_more: boolean
  readonly cursor_expired: boolean
  readonly exit_code: number
  readonly signal: string
}

// Keep a bounded tail per stream even when the Executor retains gigabytes.
const displayLimit = 256 * 1024
function outputTail(text: string): string {
  const start = text.length - displayLimit
  if (start <= 0) return text
  const first = text.charCodeAt(start)
  return text.slice(first >= 0xdc00 && first <= 0xdfff ? start + 1 : start)
}

// Match Core's token estimate v3, including the newline sent by Send line.
function inputTokens(text: string): number {
  let tokens = 0
  for (const [part, run] of text.matchAll(/([A-Za-z0-9_]+|\s+)|./gu)) {
    tokens += run ? Math.ceil(run.length / 4) : part.length
  }
  return tokens
}

export function TerminalSessionButton({ client, call, launch }: { client: LensApiClient; call: CallSummary; launch?: CallDetail }) {
  const [open, setOpen] = useState(call.state === 'RUNNING' || launch?.arguments?.interactive === true)
  const detail = useQuery({
    queryKey: [client.scopeKey, 'terminal', call.call_id],
    enabled: open && !launch,
    queryFn: async ({ signal }) => (await client.request<CallDetail>({
      route: requireRoute('CALL-03'), path: { call_id: call.call_id }, signal
    })).data
  })
  const current = launch ?? detail.data
  if (current && typeof current.arguments?.command !== 'string') return null
  return <>
    <Button variant="subtle" onClick={() => setOpen(!open)}>{open ? 'Hide terminal' : 'Show terminal'}</Button>
    {open && !current && detail.error && <p role="alert">{detail.error.message}</p>}
    {open && current && <TerminalSession client={client} detail={current} />}
  </>
}

export function TerminalSession({ client, detail }: { client: LensApiClient; detail: CallDetail }) {
  const [output, setOutput] = useState<Output & { clipped: boolean }>()
  const [error, setError] = useState<string>()
  const [input, setInput] = useState('')
  const line = input + '\n'
  const tokens = inputTokens(line)
  const control = useDirectCall(client)
  const { call_id: callId, workspace_id: workspaceId } = detail.summary
  useEffect(() => {
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout>
    let cursor = ''
    let retries = 0
    async function poll() {
      try {
        const { data } = await client.request<Output>({
          route: requireRoute('CALL-09'), path: { call_id: callId }, query: cursor ? { cursor } : {}, signal: controller.signal
        })
        if (controller.signal.aborted) return
        if (data.has_more && data.cursor === cursor) throw new Error('Terminal output cursor did not advance.')
        cursor = data.cursor
        retries = 0
        setOutput(previous => {
          const prior = data.cursor_expired ? undefined : previous
          const stdout = (prior?.stdout ?? '') + data.stdout
          const stderr = (prior?.stderr ?? '') + data.stderr
          return {
            ...data, stdout: outputTail(stdout), stderr: outputTail(stderr),
            clipped: previous?.clipped === true || stdout.length > displayLimit || stderr.length > displayLimit,
            cursor_expired: previous?.cursor_expired === true || data.cursor_expired,
            stdout_truncated: previous?.stdout_truncated === true || data.stdout_truncated,
            stderr_truncated: previous?.stderr_truncated === true || data.stderr_truncated
          }
        })
        if (data.has_more) {
          timer = setTimeout(() => { void poll() }, 0)
          return
        }
        if (!data.running) return
      } catch (reason) {
        if (controller.signal.aborted) return
        // The Call can enter RUNNING before its process has spawned.
        if (++retries > 3) {
          setError(reason instanceof Error ? reason.message : 'Terminal unavailable.')
          return
        }
      }
      timer = setTimeout(() => { void poll() }, 500)
    }
    void poll()
    return () => { clearTimeout(timer); controller.abort() }
  }, [client, callId])

  if (!output) return <p className="settings-note">{error ?? 'Connecting to terminal…'}</p>
  function send(args: Record<string, unknown>) {
    if (!workspaceId || !output || !detail.agent_id) return
    control.mutate({
      workspaceId, agentId: detail.agent_id, capabilityId: 'terminal_command_run',
      arguments: { session_id: output.session_id, cursor: output.cursor, ...args }
    }, { onSuccess: () => { if ('stdin' in args) setInput('') } })
  }
  return <section aria-label="Command session">
    <Badge color={output.running ? 'blue' : output.exit_code === 0 ? 'green' : 'yellow'}>
      {output.running ? 'Running' : output.signal || 'Exit ' + String(output.exit_code)}
    </Badge>
    {output.stdout && <pre aria-label="stdout" className="operation-text">{output.stdout}</pre>}
    {output.stderr && <pre aria-label="stderr" className="operation-text">{output.stderr}</pre>}
    {(output.stdout_truncated || output.stderr_truncated) && <p className="settings-note">Output capture limit reached.</p>}
    {output.cursor_expired && <p className="settings-note">Earlier output has expired. Showing available output.</p>}
    {output.clipped && <p className="settings-note">Only the most recent output is displayed.</p>}
    {error && <p role="alert">{error}</p>}
    {output.running && !detail.agent_id && <p role="status">This session has no owning Agent. Terminal controls are unavailable.</p>}
    {output.running && detail.agent_id && !error && <>
      {output.stdin_open && <Textarea label="Standard input" description="Input is recorded in Call history. Do not enter secrets."
        error={tokens > 1500 ? `Estimated ${tokens} tokens including the newline. Send at most 1500 tokens per line.` : undefined}
        disabled={control.isPending} onChange={event => setInput(event.target.value)} value={input} spellCheck={false} />}
      <div className="action-row">
        {output.stdin_open && <>
          <Button disabled={control.isPending || tokens > 1500} onClick={() => send({ stdin: line })}>Send line</Button>
          <Button disabled={control.isPending} variant="default" onClick={() => send({ eof: true })}>Close stdin</Button>
        </>}
        <Button color="red" variant="light" disabled={control.isPending} onClick={() => send({ stop: true })}>Stop process</Button>
      </div>
      {control.error && <p role="alert">{control.error.message}</p>}
    </>}
  </section>
}
