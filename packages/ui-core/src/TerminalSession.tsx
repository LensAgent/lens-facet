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
  readonly exit_code: number
  readonly signal: string
}

export function TerminalSessionButton({ client, call }: { client: LensApiClient; call: CallSummary }) {
  const [open, setOpen] = useState(call.state === 'RUNNING')
  const detail = useQuery({
    queryKey: [client.scopeKey, 'terminal', call.call_id],
    enabled: open,
    queryFn: async ({ signal }) => (await client.request<CallDetail>({
      route: requireRoute('CALL-03'), path: { call_id: call.call_id }, signal
    })).data
  })
  if (detail.data && typeof detail.data.arguments?.command !== 'string') return null
  return <>
    <Button variant="subtle" onClick={() => setOpen(!open)}>{open ? 'Hide terminal' : 'Show terminal'}</Button>
    {open && detail.error && <p role="alert">{detail.error.message}</p>}
    {open && detail.data && <TerminalSession client={client} detail={detail.data} />}
  </>
}

export function TerminalSession({ client, detail }: { client: LensApiClient; detail: CallDetail }) {
  const [output, setOutput] = useState<Output>()
  const [error, setError] = useState<string>()
  const [input, setInput] = useState('')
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
        cursor = data.cursor
        retries = 0
        setOutput(previous => ({ ...data, stdout: (previous?.stdout ?? '') + data.stdout, stderr: (previous?.stderr ?? '') + data.stderr }))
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
    {error && <p role="alert">{error}</p>}
    {output.running && !detail.agent_id && <p role="status">This session has no owning Agent. Terminal controls are unavailable.</p>}
    {output.running && detail.agent_id && !error && <>
      {output.stdin_open && <Textarea label="Standard input" description="Input is recorded in Call history. Do not enter secrets."
        disabled={control.isPending} onChange={event => setInput(event.target.value)} value={input} spellCheck={false} />}
      <div className="action-row">
        {output.stdin_open && <>
          <Button disabled={control.isPending} onClick={() => send({ stdin: input + '\n' })}>Send line</Button>
          <Button disabled={control.isPending} variant="default" onClick={() => send({ eof: true })}>Close stdin</Button>
        </>}
        <Button color="red" variant="light" disabled={control.isPending} onClick={() => send({ stop: true })}>Stop process</Button>
      </div>
      {control.error && <p role="alert">{control.error.message}</p>}
    </>}
  </section>
}
