import { requireRoute, type LensApiClient } from '@lens/api-client'
import type { CallDetail, CallSummary, TerminalPage } from '@lens/contracts-types'
import { Badge, Button, Textarea, TextInput } from '@mantine/core'
import { useQuery } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { useDirectCall } from './direct-call.js'
import type { openDisplay } from './terminal-display.js'

// Keep a bounded tail of raw output even when the Executor retains gigabytes.
const displayLimit = 256 * 1024
function outputTail(text: string): string {
  const start = text.length - displayLimit
  if (start <= 0) return text
  const first = text.charCodeAt(start)
  return text.slice(first >= 0xdc00 && first <= 0xdfff ? start + 1 : start)
}

// Match Core's token estimate v3, including the line terminator sent by Send line.
function inputTokens(text: string): number {
  let tokens = 0
  for (const [part, run] of text.matchAll(/([A-Za-z0-9_]+|\s+)|./gu)) {
    tokens += run ? Math.ceil(run.length / 4) : part.length
  }
  return tokens
}

export function TerminalButton({ client, call, launch }: { client: LensApiClient; call: CallSummary; launch?: CallDetail }) {
  const [open, setOpen] = useState(call.state === 'RUNNING' || launch?.arguments?.tty === true)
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
    {open && current && <Terminal client={client} detail={current} />}
  </>
}

export function Terminal({ client, detail }: { client: LensApiClient; detail: CallDetail }) {
  const host = useRef<HTMLDivElement>(null)
  const [output, setOutput] = useState<TerminalPage>()
  const [raw, setRaw] = useState('')
  const [error, setError] = useState<string>()
  const [attempt, retry] = useState(0)
  const { call_id: callId, workspace_id: workspaceId } = detail.summary
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    const decoder = new TextDecoder()
    let render: Awaited<ReturnType<typeof openDisplay>> | undefined
    let timer: ReturnType<typeof setTimeout>
    let cursor = 0
    let retries = 0
    setOutput(undefined)
    setError(undefined)
    setRaw('')
    async function poll() {
      let data: TerminalPage
      try {
        data = (await client.request<TerminalPage>({
          route: requireRoute('CALL-09'), path: { call_id: callId }, query: { cursor: String(cursor) }, signal
        })).data
        retries = 0
      } catch (reason) {
        if (signal.aborted) return
        if (++retries > 3) {
          setError(reason instanceof Error ? reason.message : 'Terminal unavailable.')
          return
        }
        timer = setTimeout(() => { void poll() }, 500)
        return
      }
      if (signal.aborted || !host.current) return
      try {
        const bytes = Uint8Array.from(atob(data.raw_base64), character => character.charCodeAt(0))
        if (data.offset !== cursor || data.next_offset !== cursor + bytes.length || (data.has_more && !bytes.length)) {
          throw new Error('The terminal output is incomplete. Reload to replay the terminal.')
        }
        const text = decoder.decode(bytes, { stream: data.running || data.has_more })
        if (text) setRaw(previous => outputTail(previous + text))
        if (!render) {
          const { openDisplay } = await import('./terminal-display.js')
          signal.throwIfAborted()
          render = await openDisplay(host.current, data, signal)
        }
        await render(data, bytes)
        if (signal.aborted) return
        cursor = data.next_offset
        setOutput(data)
        if (data.running || data.has_more) timer = setTimeout(() => { void poll() }, data.has_more ? 0 : 500)
      } catch (reason) {
        if (!signal.aborted) setError(reason instanceof Error ? reason.message : 'Could not display this terminal.')
      }
    }
    void poll()
    return () => { clearTimeout(timer); controller.abort() }
  }, [client, callId, attempt])

  return <section aria-label="Terminal">
    {output ? <div className="action-row">
      <Badge color={output.running ? 'blue' : output.exit_code === 0 ? 'green' : 'yellow'}>
        {output.running ? output.state : output.signal || 'Exit ' + String(output.exit_code)}
      </Badge>
      <code>{output.terminal_id}</code>
      <span>{output.tty ? 'TTY' : 'Pipe'} · {output.columns} × {output.rows}</span>
    </div> : !error && <p className="settings-note">Connecting to terminal…</p>}
    <div className="lens-terminal" ref={host} />
    {raw && <details><summary>Raw output · recent text</summary>
      <pre aria-label="Raw output" className="operation-text">{raw}</pre>
    </details>}
    {error && <div role="alert">{error} <Button onClick={() => retry(attempt + 1)}>Reload terminal</Button></div>}
    {output?.running && detail.agent_id && workspaceId && !error &&
      <TerminalControls host={host.current} client={client} agentId={detail.agent_id} workspaceId={workspaceId} output={output} />}
  </section>
}

function TerminalControls({ client, agentId, workspaceId, output, host }: {
  client: LensApiClient; agentId: string; workspaceId: string; output: TerminalPage; host: HTMLDivElement | null
}) {
  const [input, setInput] = useState('')
  const [mouse, setMouse] = useState(false)
  const line = input + (output.tty ? '\r' : '\n')
  const tokens = inputTokens(line)
  const { mutate, isPending, error } = useDirectCall(client)
  const terminalId = output.terminal_id
  function send(args: Record<string, unknown>, clear = false) {
    mutate({ workspaceId, agentId, capabilityId: 'terminal_interact', arguments: { terminal_id: terminalId, ...args } },
      { onSuccess: () => { if (clear) setInput('') } })
  }

  useEffect(() => {
    const screen = host?.querySelector<HTMLElement>('.xterm-screen')
    if (!screen || !mouse || isPending || !output.stdin_open) return
    function click(event: MouseEvent) {
      const bounds = (event.currentTarget as HTMLElement).getBoundingClientRect()
      const column = 1 + Math.floor((event.clientX - bounds.left) / bounds.width * output.columns)
      const row = 1 + Math.floor((event.clientY - bounds.top) / bounds.height * output.rows)
      if (column < 1 || row < 1 || column > output.columns || row > output.rows) return
      mutate({ workspaceId, agentId, capabilityId: 'terminal_interact', arguments: {
        terminal_id: terminalId, mouse: { action: 'click', column, row }
      } })
    }
    screen.addEventListener('click', click)
    return () => screen.removeEventListener('click', click)
  }, [agentId, host, isPending, mouse, mutate, output.columns, output.rows, output.stdin_open, terminalId, workspaceId])

  return <>
    {output.stdin_open && <>
      <Textarea label="Standard input" description="Input is recorded in Call history. Do not enter secrets."
        error={tokens > 1500 ? `Estimated ${tokens} tokens including the newline. Send at most 1500 tokens per line.` : undefined}
        disabled={isPending} onChange={event => setInput(event.target.value)} value={input} spellCheck={false} />
      <div className="action-row">
        <Button disabled={isPending || tokens > 1500} onClick={() => send({ input: line }, true)}>Send line</Button>
        <Button disabled={isPending || !input || inputTokens(input) > 1500} variant="default"
          onClick={() => send(output.tty ? { paste: input } : { input }, true)}>Send without newline</Button>
        <Button disabled={isPending} variant="default" onClick={() => send({ action: 'eof' })}>Send EOF</Button>
      </div>
      {output.tty && <div className="action-row">
        {['Escape', 'Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Enter'].map(key =>
          <Button key={key} size="compact-sm" disabled={isPending} variant="default" onClick={() => send({ keys: [key] })}>{key}</Button>)}
        <label><input type="checkbox" checked={mouse} onChange={event => setMouse(event.currentTarget.checked)} /> Forward clicks</label>
      </div>}
    </>}
    {output.tty && <form className="action-row" key={`${output.columns}x${output.rows}`} onSubmit={event => {
      event.preventDefault()
      const fields = new FormData(event.currentTarget)
      send({ action: 'resize', columns: Number(fields.get('columns')), rows: Number(fields.get('rows')) })
    }}>
      <TextInput aria-label="Columns" name="columns" type="number" min={2} max={512} w={90} defaultValue={output.columns} required />
      ×
      <TextInput aria-label="Rows" name="rows" type="number" min={2} max={256} w={90} defaultValue={output.rows} required />
      <Button variant="default" type="submit" disabled={isPending}>Resize</Button>
    </form>}
    <div className="action-row">
      <Button disabled={isPending} variant="default" onClick={() => send({ action: 'interrupt' })}>Interrupt</Button>
      <Button color="red" variant="light" disabled={isPending} onClick={() => send({ action: 'kill' })}>Stop process</Button>
    </div>
    {error && <p role="alert">{error.message}</p>}
  </>
}
