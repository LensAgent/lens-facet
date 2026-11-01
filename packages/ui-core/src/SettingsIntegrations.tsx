import { LensApiError, ROUTE_BY_ID, type LensApiClient, type RouteDefinition } from '@lens/api-client'
import type { ConfigDocument } from '@lens/contracts-types'
import { Button, Input, NativeSelect, SegmentedControl, Textarea } from '@mantine/core'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { applyEdits, modify, parse as parseJsonc, type ParseError } from 'jsonc-parser'
import { Plus, RefreshCw, Trash2 } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { deriveServerId, tokenHeaders } from './mcp-server-form.js'
import { EmptyState, LoadingState } from './presentation.js'
import { ErrorDetail } from './RouteRunner.js'
import { ConfigWarnings } from './config-diagnostics.js'

const CONFIG_QUERY_KEY = ['lens-settings', 'config']
const SERVER_ID_PATTERN = /^[a-z0-9][a-z0-9._-]{0,63}$/

interface ParsedMcpHeader {
  readonly name: string
  readonly envName: string
  /** A literal credential held in the Core configuration. */
  readonly secret?: boolean
}

interface ParsedMcpServer {
  /** The server exactly as configured, so a partial editor can write back a merge. */
  readonly raw: Readonly<Record<string, unknown>>
  /** The header holding a literal credential, when one is configured. */
  readonly secretHeaderName: string | null
  readonly id: string
  readonly transport: 'http' | 'stdio'
  readonly endpoint: string
  readonly command: string
  readonly args: string
  readonly protocol: 'auto' | 'legacy' | '2026-07-28'
  readonly timeoutMs: string
  readonly outputLimitBytes: string
  readonly headers: readonly ParsedMcpHeader[]
}

interface ParsedLspServer {
  readonly id: string
  readonly command: string
  readonly args: string
  readonly project: string
  readonly maxFrameBytes: string
  readonly maxBufferBytes: string
  readonly initializationOptions: string
}

const formatting = { formattingOptions: { insertSpaces: true, tabSize: 2, eol: '\n' } }

/**
 * MCP and LSP capability pages (2026-08-21) — configure the two config sections added to the
 * `lens-core` backend alongside its Capability system expansion (8 → 20 entries,
 * verified live): `mcpServers` (real MCP HTTP client, `kind: 'mcp'` Capabilities) and
 * `lspServers` (`kind: 'lsp'`, `lsp_request` Capability). Both are optional
 * `Record<id, config>` maps that start **empty** — unlike Providers/Roles in
 * `SettingsModels.tsx` (fixed pre-existing entries you only edit), these pages need
 * full add/edit/remove of arbitrarily-named entries, still via the same
 * `CFG-01 → CFG-03 validate-and-replace (CAS)` flow.
 *
 * Field scope (per user decision 2026-08-21):
 * - MCP: `endpoint`, `timeoutMs`, `outputLimitBytes` are plain fields; `headers` is a
 *   dynamic add/remove list of header-name → environment-variable-name pairs,
 *   reusing the same `{ env: "VAR" }` `SecretReference` shape `ProviderCard` in
 *   `SettingsModels.tsx` already uses for provider `apiKey`.
 * - LSP: `command`, `project`, `maxFrameBytes`, `maxBufferBytes` are plain fields;
 *   `args` is a one-per-line textarea (→ string array); `initializationOptions` is
 *   arbitrary/untyped JSON (`Type.Unknown()` in the real schema, no fixed shape) —
 *   exposed as a raw JSON textarea, parsed and validated client-side before submit
 *   rather than sent to the server to fail there.
 *
 * Server IDs are validated client-side against the real schema pattern
 * (`^[a-z0-9][a-z0-9._-]{0,63}$`, ≤64 chars, see `config/schema.ts`
 * `McpServerIdSchema`/`LspServerIdSchema`). This is not just a fail-fast nicety:
 * verified live against the real backend (2026-08-21) that the server did **not**
 * actually enforce this pattern on Record keys — a candidate config with an ID like
 * `"Bad ID!"` came back `valid: true` — while it correctly rejects missing required
 * fields and `additionalProperties: false` violations on the same object. This
 * looks like a TypeBox `Type.Record(<pattern-keyed string>, ...)` → JSON Schema gap
 * on the backend (key patterns not translated into enforced `patternProperties`),
 * not something this UI can rely on the server to catch. The client-side check here
 * is therefore the only real enforcement of this constraint today.
 */
export type SettingsIntegrationSection = 'mcp' | 'lsp'

export function SettingsIntegrations({
  client,
  section
}: {
  readonly client: LensApiClient
  readonly section: SettingsIntegrationSection
}) {
  const configQuery = useQuery({
    queryKey: CONFIG_QUERY_KEY,
    queryFn: async ({ signal }) => client.request<ConfigDocument>({ route: requireRoute('CFG-01'), signal }),
    meta: { readRoute: '/api/v1/config' }
  })

  if (configQuery.isPending) return <LoadingState>Loading configuration…</LoadingState>
  if (configQuery.error) return <ErrorDetail error={normalizeError(configQuery.error)} />

  const document = configQuery.data.data
  if (document.content_omitted || document.content === null) {
    return (
      <div className="settings-section">
        <p className="settings-intro">
          The on-disk configuration candidate is larger than this UI edits inline (over 2 MiB).
          Use &quot;Open configuration file&quot; instead.
        </p>
      </div>
    )
  }

  const mcpServers = parseMcpServers(document.content)
  const lspServers = parseLspServers(document.content)

  return (
    <div className="settings-section">
      <header className="settings-section__header">
        <div>
          <span className="settings-kicker">Capability</span>
          <h2>{section === 'mcp' ? 'MCP' : 'LSP'}</h2>
          <p className="settings-intro">
            Configure {section === 'mcp' ? 'MCP servers' : 'LSP servers'} available to <code>lens-core</code>.
          </p>
        </div>
      </header>

      <ConfigWarnings document={document} />

      {section === 'mcp' && <>
        <AddMcpServerForm client={client} document={document} existingIds={mcpServers.map((s) => s.id)} />
        <h3 className="settings-subheading">MCP Servers</h3>
        {mcpServers.length === 0 && <EmptyState>No MCP servers are configured.</EmptyState>}
        {mcpServers.map((server) => (
          server.transport === 'stdio'
            ? <StdioMcpServerCard key={server.id} client={client} document={document} server={server} />
            : <McpServerCard key={server.id} client={client} document={document} server={server} />
        ))}
      </>}

      {section === 'lsp' && <>
        <AddLspServerForm client={client} document={document} existingIds={lspServers.map((s) => s.id)} />
        <h3 className="settings-subheading">LSP Servers</h3>
        {lspServers.length === 0 && <EmptyState>No LSP servers are configured.</EmptyState>}
        {lspServers.map((server) => (
          <LspServerCard key={server.id} client={client} document={document} server={server} />
        ))}
      </>}
    </div>
  )
}

function StdioMcpServerCard({ client, document, server }: {
  readonly client: LensApiClient; readonly document: ConfigDocument; readonly server: ParsedMcpServer
}) {
  const queryClient = useQueryClient()
  const [command, setCommand] = useState(server.command)
  const [args, setArgs] = useState(server.args)
  const [protocol, setProtocol] = useState(server.protocol)
  useEffect(() => { setCommand(server.command); setArgs(server.args); setProtocol(server.protocol) }, [server.command, server.args, server.protocol])
  const apply = useMutation({
    mutationFn: () => writeConfigValue(client, document, ['mcpServers', server.id], {
      ...server.raw, transport: 'stdio', protocol, command: command.trim(), args: args === server.args ? server.raw.args ?? [] : argumentLines(args)
    }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: CONFIG_QUERY_KEY })
  })
  const remove = useMutation({
    mutationFn: () => removeEntry(client, document, ['mcpServers', server.id]),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: CONFIG_QUERY_KEY })
  })
  return <div className="settings-provider">
    <header><strong>{server.id}</strong></header>
    <McpDiscovery client={client} document={document} serverId={server.id} />
    <label><span>Command</span><Input value={command} onChange={event => setCommand(event.currentTarget.value)} /></label>
    <label><span>Arguments (one per line)</span><Textarea value={args} onChange={event => setArgs(event.currentTarget.value)} /></label>
    <ProtocolSelect value={protocol} onChange={setProtocol} />
    <p className="settings-note">Runs on the Core host. Environment settings remain in the configuration file.</p>
    <div className="action-row">
      <Button type="button" disabled={command.trim().length === 0 || apply.isPending || command === server.command && args === server.args && protocol === server.protocol} onClick={() => apply.mutate()}>Apply</Button>
      <Button type="button" variant="default" disabled={remove.isPending} onClick={() => remove.mutate()}><Trash2 size={14} /> Remove server</Button>
    </div>
    {apply.error !== null && <ErrorDetail error={normalizeError(apply.error)} />}
    {remove.error !== null && <ErrorDetail error={normalizeError(remove.error)} />}
    {applySuccessNote(apply)}
  </div>
}

function McpServerCard({
  client,
  document,
  server
}: {
  readonly client: LensApiClient
  readonly document: ConfigDocument
  readonly server: ParsedMcpServer
}) {
  const queryClient = useQueryClient()
  const [endpoint, setEndpoint] = useState(server.endpoint)
  const [token, setToken] = useState('')
  useEffect(() => {
    setEndpoint(server.endpoint)
    setToken('')
  }, [server])
  const holdsToken = server.secretHeaderName !== null

  const apply = useMutation({
    mutationFn: async (): Promise<ConfigDocument> => writeMcpServer(client, document, server.id, {
      base: server.raw,
      endpoint: endpoint.trim(),
      // Unshown here, and carried through untouched by the merge above.
      timeoutMs: server.timeoutMs,
      outputLimitBytes: server.outputLimitBytes,
      headers: server.headers,
      token,
      ...(server.secretHeaderName === null ? {} : { tokenHeaderName: server.secretHeaderName })
    }),
    onSuccess: () => {
      setToken('')
      void queryClient.invalidateQueries({ queryKey: CONFIG_QUERY_KEY })
    }
  })

  const remove = useMutation({
    mutationFn: async (): Promise<ConfigDocument> => removeEntry(client, document, ['mcpServers', server.id]),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: CONFIG_QUERY_KEY })
  })

  const changed = endpoint !== server.endpoint || token.trim().length > 0
  const invalid = endpoint.trim().length === 0

  return (
    <div className="settings-provider">
      <header>
        <strong>{server.id}</strong>
      </header>
      <McpDiscovery client={client} document={document} serverId={server.id} />
      <label>
        <span>Endpoint</span>
        <Input value={endpoint} placeholder="https://mcp.example.com/mcp" onChange={(event) => setEndpoint(event.target.value)} />
      </label>
      <label>
        <span>Token</span>
        <Input
          autoComplete="off"
          onChange={(event) => setToken(event.target.value)}
          placeholder={holdsToken ? '•••••••••••• (stored)' : 'Sent as an Authorization header'}
          type="password"
          value={token}
        />
        <small>
          {holdsToken
            ? `Stored in the Core configuration as ${server.secretHeaderName}. Type a new one to replace it; leave blank to keep it.`
            : 'Stored in the Core configuration.'}
        </small>
      </label>
      {/* Anything set outside these two fields is preserved rather than shown, so editing an
          endpoint cannot quietly discard it. */}
      {otherSettingsNote(server)}
      <div className="action-row">
        <Button type="button" variant="filled" disabled={!changed || invalid || apply.isPending} onClick={() => apply.mutate()}>
          {apply.isPending ? 'Applying…' : 'Apply'}
        </Button>
        <Button type="button" variant="default" disabled={remove.isPending} onClick={() => remove.mutate()}>
          <Trash2 size={14} /> Remove server
        </Button>
      </div>
      {apply.error !== null && <ErrorDetail error={normalizeError(apply.error)} />}
      {remove.error !== null && <ErrorDetail error={normalizeError(remove.error)} />}
      {applySuccessNote(apply)}
    </div>
  )
}

function McpDiscovery({ client, document, serverId }: { readonly client: LensApiClient; readonly document: ConfigDocument; readonly serverId: string }) {
  const queryClient = useQueryClient()
  const discovery = document.mcp_discovery?.[serverId]
  const refresh = useMutation({
    mutationFn: () => client.request({ route: requireRoute('CFG-07'), path: { server_id: serverId }, body: {} }),
    onSettled: () => void queryClient.invalidateQueries({ queryKey: CONFIG_QUERY_KEY })
  })
  return <>
    <p className="settings-note">{discovery === undefined ? 'Discovery status unavailable or pending restart.'
      : discovery.state === 'succeeded' ? `Latest discovery succeeded${discovery.tool_count === null ? '.' : `: ${discovery.tool_count} tools.`}`
        : `Latest discovery failed${discovery.error_code === undefined ? '.' : `: ${discovery.error_code}.`} Previously discovered tools may remain available.`}</p>
    <Button size="compact-sm" variant="default" leftSection={<RefreshCw size={14} />} loading={refresh.isPending}
      disabled={discovery === undefined} onClick={() => refresh.mutate()}>Refresh discovery</Button>
    {refresh.error !== null && <ErrorDetail error={normalizeError(refresh.error)} />}
  </>
}

/** Names the settings this card keeps but does not show, so their presence is not a surprise. */
function otherSettingsNote(server: ParsedMcpServer): ReactNode {
  const kept: string[] = []
  if (server.timeoutMs.length > 0) kept.push(`timeout ${server.timeoutMs}ms`)
  if (server.outputLimitBytes.length > 0) kept.push(`output limit ${server.outputLimitBytes} bytes`)
  const boundHeaders = server.headers.filter((header) => header.secret !== true).map((header) => header.name)
  if (boundHeaders.length > 0) kept.push(`headers ${boundHeaders.join(', ')}`)
  if (kept.length === 0) return null
  return <p className="settings-note">Also configured and preserved: {kept.join('; ')}.</p>
}


function AddMcpServerForm({
  client,
  document,
  existingIds
}: {
  readonly client: LensApiClient
  readonly document: ConfigDocument
  readonly existingIds: readonly string[]
}) {
  const queryClient = useQueryClient()
  const [id, setId] = useState('')
  const [endpoint, setEndpoint] = useState('')
  const [token, setToken] = useState('')
  const [transport, setTransport] = useState<'http' | 'stdio'>('http')
  const [command, setCommand] = useState('')
  const [args, setArgs] = useState('')
  const [protocol, setProtocol] = useState<'auto' | 'legacy' | '2026-07-28'>('auto')
  // Left blank the id follows the endpoint, so the common case needs an endpoint and a token only.
  const effectiveId = id.trim().length > 0 ? id.trim() : transport === 'http' ? deriveServerId(endpoint, existingIds) : ''

  const create = useMutation({
    mutationFn: async (): Promise<ConfigDocument> => {
      validateServerId(effectiveId, existingIds)
      if (transport === 'stdio') return writeConfigValue(client, document, ['mcpServers', effectiveId], {
        transport: 'stdio', protocol, command: command.trim(), args: argumentLines(args)
      })
      return writeMcpServer(client, document, effectiveId, {
        endpoint: endpoint.trim(),
        timeoutMs: '',
        outputLimitBytes: '',
        headers: [],
        token
      })
    },
    onSuccess: () => {
      setId('')
      setEndpoint('')
      setToken('')
      setCommand('')
      setArgs('')
      void queryClient.invalidateQueries({ queryKey: CONFIG_QUERY_KEY })
    }
  })

  return (
    <div className="settings-provider settings-provider--new">
      <header><strong>Add MCP server</strong></header>
      <SegmentedControl aria-label="MCP transport" value={transport} onChange={value => setTransport(value as 'http' | 'stdio')}
        data={[{ value: 'http', label: 'HTTP' }, { value: 'stdio', label: 'Local process' }]} />
      <label>
        <span>Server ID {transport === 'http' && <small>(optional)</small>}</span>
        <Input
          onChange={(event) => setId(event.target.value)}
          placeholder={endpoint.trim().length > 0 && deriveServerId(endpoint, existingIds).length > 0
            ? deriveServerId(endpoint, existingIds)
            : 'e.g. search-tools'}
          value={id}
        />
      </label>
      {transport === 'http' ? <>
      <label>
        <span>Endpoint</span>
        <Input value={endpoint} placeholder="https://mcp.example.com/mcp" onChange={(event) => setEndpoint(event.target.value)} />
      </label>
      <label>
        <span>Token</span>
        <Input
          autoComplete="off"
          onChange={(event) => setToken(event.target.value)}
          placeholder="Sent as an Authorization header"
          type="password"
          value={token}
        />
        <small>Stored in the Core configuration.</small>
      </label>
      </> : <>
        <label><span>Command</span><Input value={command} onChange={event => setCommand(event.currentTarget.value)} /></label>
        <label><span>Arguments (one per line)</span><Textarea value={args} onChange={event => setArgs(event.currentTarget.value)} /></label>
        <ProtocolSelect value={protocol} onChange={setProtocol} />
        <p className="settings-note">Runs on the Core host.</p>
      </>}
      <div className="action-row">
        <Button
          type="button"
          variant="filled"
          disabled={effectiveId.length === 0 || (transport === 'http' ? endpoint.trim().length === 0 : command.trim().length === 0) || create.isPending}
          onClick={() => create.mutate()}
        >
          <Plus size={14} /> {create.isPending ? 'Adding…' : 'Add server'}
        </Button>
      </div>
      {create.error !== null && <ErrorDetail error={normalizeError(create.error)} />}
    </div>
  )
}

function LspServerCard({
  client,
  document,
  server
}: {
  readonly client: LensApiClient
  readonly document: ConfigDocument
  readonly server: ParsedLspServer
}) {
  const queryClient = useQueryClient()
  const [command, setCommand] = useState(server.command)
  const [args, setArgs] = useState(server.args)
  const [project, setProject] = useState(server.project)
  const [maxFrameBytes, setMaxFrameBytes] = useState(server.maxFrameBytes)
  const [maxBufferBytes, setMaxBufferBytes] = useState(server.maxBufferBytes)
  const [initializationOptions, setInitializationOptions] = useState(server.initializationOptions)
  useEffect(() => {
    setCommand(server.command)
    setArgs(server.args)
    setProject(server.project)
    setMaxFrameBytes(server.maxFrameBytes)
    setMaxBufferBytes(server.maxBufferBytes)
    setInitializationOptions(server.initializationOptions)
  }, [server])

  const apply = useMutation({
    mutationFn: async (): Promise<ConfigDocument> => writeLspServer(client, document, server.id, {
      command: command.trim(),
      args,
      project: project.trim(),
      maxFrameBytes: maxFrameBytes.trim(),
      maxBufferBytes: maxBufferBytes.trim(),
      initializationOptions
    }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: CONFIG_QUERY_KEY })
  })

  const remove = useMutation({
    mutationFn: async (): Promise<ConfigDocument> => removeEntry(client, document, ['lspServers', server.id]),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: CONFIG_QUERY_KEY })
  })

  const changed = command !== server.command
    || args !== server.args
    || project !== server.project
    || maxFrameBytes !== server.maxFrameBytes
    || maxBufferBytes !== server.maxBufferBytes
    || initializationOptions !== server.initializationOptions
  const invalid = command.trim().length === 0

  return (
    <div className="settings-provider">
      <header>
        <strong>{server.id}</strong>
      </header>
      <label>
        <span>Command</span>
        <Input value={command} placeholder="typescript-language-server" onChange={(event) => setCommand(event.target.value)} />
      </label>
      <label>
        <span>Args (one per line)</span>
        <Textarea rows={3} value={args} placeholder={'--stdio'} onChange={(event) => setArgs(event.target.value)} />
      </label>
      <label>
        <span>Project (empty = default)</span>
        <Input value={project} onChange={(event) => setProject(event.target.value)} />
      </label>
      <label>
        <span>Max frame bytes (empty = default)</span>
        <Input type="number" min={1024} value={maxFrameBytes} onChange={(event) => setMaxFrameBytes(event.target.value)} />
      </label>
      <label>
        <span>Max buffer bytes (empty = default)</span>
        <Input type="number" min={4096} value={maxBufferBytes} onChange={(event) => setMaxBufferBytes(event.target.value)} />
      </label>
      <label>
        <span>Initialization options (raw JSON, empty = unset)</span>
        <Textarea
          rows={4}
          value={initializationOptions}
          placeholder={'{\n  "key": "value"\n}'}
          onChange={(event) => setInitializationOptions(event.target.value)}
        />
      </label>
      <div className="action-row">
        <Button type="button" variant="filled" disabled={!changed || invalid || apply.isPending} onClick={() => apply.mutate()}>
          {apply.isPending ? 'Applying…' : 'Apply'}
        </Button>
        <Button type="button" variant="default" disabled={remove.isPending} onClick={() => remove.mutate()}>
          <Trash2 size={14} /> Remove server
        </Button>
      </div>
      {apply.error !== null && <ErrorDetail error={normalizeError(apply.error)} />}
      {remove.error !== null && <ErrorDetail error={normalizeError(remove.error)} />}
      {applySuccessNote(apply)}
    </div>
  )
}

function AddLspServerForm({
  client,
  document,
  existingIds
}: {
  readonly client: LensApiClient
  readonly document: ConfigDocument
  readonly existingIds: readonly string[]
}) {
  const queryClient = useQueryClient()
  const [id, setId] = useState('')
  const [command, setCommand] = useState('')

  const create = useMutation({
    mutationFn: async (): Promise<ConfigDocument> => {
      const trimmedId = id.trim()
      validateServerId(trimmedId, existingIds)
      return writeLspServer(client, document, trimmedId, {
        command: command.trim(), args: '', project: '', maxFrameBytes: '', maxBufferBytes: '', initializationOptions: ''
      })
    },
    onSuccess: () => {
      setId('')
      setCommand('')
      void queryClient.invalidateQueries({ queryKey: CONFIG_QUERY_KEY })
    }
  })

  return (
    <div className="settings-provider settings-provider--new">
      <header><strong>Add LSP server</strong></header>
      <label>
        <span>Server ID</span>
        <Input value={id} placeholder="e.g. typescript" onChange={(event) => setId(event.target.value)} />
      </label>
      <label>
        <span>Command</span>
        <Input value={command} placeholder="typescript-language-server" onChange={(event) => setCommand(event.target.value)} />
      </label>
      <div className="action-row">
        <Button
          type="button"
          variant="filled"
          disabled={id.trim().length === 0 || command.trim().length === 0 || create.isPending}
          onClick={() => create.mutate()}
        >
          <Plus size={14} /> {create.isPending ? 'Adding…' : 'Add server'}
        </Button>
      </div>
      {create.error !== null && <ErrorDetail error={normalizeError(create.error)} />}
    </div>
  )
}

// ---- shared write helpers ----

async function writeMcpServer(
  client: LensApiClient,
  document: ConfigDocument,
  id: string,
  fields: {
    readonly endpoint: string
    readonly timeoutMs: string
    readonly outputLimitBytes: string
    readonly headers: readonly ParsedMcpHeader[]
    /** A newly typed credential stored in the Core configuration. */
    readonly token?: string
    /** The header the token belongs to, when the server already authenticates through another name. */
    readonly tokenHeaderName?: string
    /** The configured record to merge into, so unshown settings survive. */
    readonly base?: Readonly<Record<string, unknown>>
  }
): Promise<ConfigDocument> {
  if (fields.endpoint.length === 0) throw new LensApiError({ message: 'An endpoint is required.', code: 'CLIENT_INPUT_INVALID' })
  // Starting from the configured record keeps settings this form does not show. Rebuilding from the
  // visible fields alone would delete a timeout or an extra header the moment an endpoint was edited.
  const value: Record<string, unknown> = { ...(fields.base ?? {}), endpoint: fields.endpoint }
  const timeoutMs = Number.parseInt(fields.timeoutMs, 10)
  if (Number.isInteger(timeoutMs) && timeoutMs > 0) value.timeoutMs = timeoutMs
  else if (fields.timeoutMs.trim().length > 0) delete value.timeoutMs
  const outputLimitBytes = Number.parseInt(fields.outputLimitBytes, 10)
  if (Number.isInteger(outputLimitBytes) && outputLimitBytes > 0) value.outputLimitBytes = outputLimitBytes
  else if (fields.outputLimitBytes.trim().length > 0) delete value.outputLimitBytes
  const validHeaders = fields.headers.filter((header) => header.name.trim().length > 0
    && (header.secret === true || header.envName.trim().length > 0))
  const originalHeaders = typeof fields.base?.headers === 'object' && fields.base.headers !== null
    ? fields.base.headers as Readonly<Record<string, unknown>> : {}
  const headers: Record<string, unknown> = Object.fromEntries(validHeaders.map((header) => [
    header.name.trim(),
    header.secret === true ? originalHeaders[header.name] : { env: header.envName.trim() }
  ]))
  // A freshly typed token replaces whatever held that header before.
  Object.assign(headers, tokenHeaders(fields.token ?? '', fields.tokenHeaderName ?? 'Authorization'))
  if (Object.keys(headers).length > 0) value.headers = headers
  return writeConfigValue(client, document, ['mcpServers', id], value)
}

async function writeLspServer(
  client: LensApiClient,
  document: ConfigDocument,
  id: string,
  fields: {
    readonly command: string
    readonly args: string
    readonly project: string
    readonly maxFrameBytes: string
    readonly maxBufferBytes: string
    readonly initializationOptions: string
  }
): Promise<ConfigDocument> {
  if (fields.command.length === 0) throw new LensApiError({ message: 'A command is required.', code: 'CLIENT_INPUT_INVALID' })
  const value: Record<string, unknown> = { command: fields.command }
  const argList = fields.args.split('\n').map((entry) => entry.trim()).filter((entry) => entry.length > 0)
  if (argList.length > 0) value.args = argList
  if (fields.project.length > 0) value.project = fields.project
  const maxFrameBytes = Number.parseInt(fields.maxFrameBytes, 10)
  if (Number.isInteger(maxFrameBytes) && maxFrameBytes > 0) value.maxFrameBytes = maxFrameBytes
  const maxBufferBytes = Number.parseInt(fields.maxBufferBytes, 10)
  if (Number.isInteger(maxBufferBytes) && maxBufferBytes > 0) value.maxBufferBytes = maxBufferBytes
  if (fields.initializationOptions.trim().length > 0) {
    try {
      value.initializationOptions = JSON.parse(fields.initializationOptions)
    } catch {
      throw new LensApiError({ message: 'Initialization options must be valid JSON.', code: 'CLIENT_INPUT_INVALID' })
    }
  }
  return writeConfigValue(client, document, ['lspServers', id], value)
}

async function writeConfigValue(
  client: LensApiClient,
  document: ConfigDocument,
  path: (string | number)[],
  value: unknown
): Promise<ConfigDocument> {
  const content = document.content
  if (content === null) throw new Error('Config content is unavailable.')
  const nextContent = applyEdits(content, modify(content, path, value, formatting))
  return validateAndWrite(client, document, nextContent)
}

async function removeEntry(client: LensApiClient, document: ConfigDocument, path: (string | number)[]): Promise<ConfigDocument> {
  const content = document.content
  if (content === null) throw new Error('Config content is unavailable.')
  const nextContent = applyEdits(content, modify(content, path, undefined, formatting))
  return validateAndWrite(client, document, nextContent)
}

async function validateAndWrite(client: LensApiClient, document: ConfigDocument, nextContent: string): Promise<ConfigDocument> {
  const response = await client.request<ConfigDocument>({
    route: requireRoute('CFG-03'),
    body: { content: nextContent, expected_file_digest: document.file_digest }
  })
  return response.data
}

function validateServerId(id: string, existingIds: readonly string[]): void {
  if (!SERVER_ID_PATTERN.test(id)) {
    throw new LensApiError({
      message: 'Server ID must match ^[a-z0-9][a-z0-9._-]{0,63}$ (lowercase letters, digits, dot, underscore, hyphen; up to 64 characters).',
      code: 'CLIENT_INPUT_INVALID'
    })
  }
  if (existingIds.includes(id)) {
    throw new LensApiError({ message: `A server with ID "${id}" already exists.`, code: 'CLIENT_INPUT_INVALID' })
  }
}

function applySuccessNote(mutation: { readonly isSuccess: boolean; readonly data: ConfigDocument | undefined }): ReactNode {
  if (!mutation.isSuccess || mutation.data === undefined) return null
  return (
    <p className="settings-note">
      Saved.
      {mutation.data.pending_restart.length > 0
        ? ` Some changes require a restart to take effect: ${mutation.data.pending_restart.join(', ')}.`
        : ' Applied without a restart.'}
    </p>
  )
}

function parseMcpServers(content: string): readonly ParsedMcpServer[] {
  const errors: ParseError[] = []
  const parsed: unknown = parseJsonc(content, errors, { allowTrailingComma: true })
  if (typeof parsed !== 'object' || parsed === null) return []
  const servers = (parsed as Record<string, unknown>).mcpServers
  if (typeof servers !== 'object' || servers === null) return []
  return Object.entries(servers as Record<string, unknown>).map(([id, value]) => {
    const record = (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>
    const endpoint = typeof record.endpoint === 'string' ? record.endpoint : ''
    const transport = record.transport === 'stdio' ? 'stdio' : 'http'
    const command = typeof record.command === 'string' ? record.command : ''
    const args = Array.isArray(record.args) ? record.args.filter((entry): entry is string => typeof entry === 'string').join('\n') : ''
    const protocol = record.protocol === 'legacy' || record.protocol === '2026-07-28' ? record.protocol : 'auto'
    const timeoutMs = typeof record.timeoutMs === 'number' ? String(record.timeoutMs) : ''
    const outputLimitBytes = typeof record.outputLimitBytes === 'number' ? String(record.outputLimitBytes) : ''
    const headersRecord = (typeof record.headers === 'object' && record.headers !== null ? record.headers : {}) as Record<string, unknown>
    const headers = Object.entries(headersRecord).map(([name, secret]) => {
      const secretRecord = (typeof secret === 'object' && secret !== null ? secret : {}) as Record<string, unknown>
      const envName = typeof secretRecord.env === 'string' ? secretRecord.env : ''
      // Preserve literal values from the strong-trust configuration document without displaying them.
      const isSecret = typeof secret === 'string'
      return { name, envName, secret: isSecret }
    })
    const secretHeaderName = headers.find((header) => header.secret === true)?.name ?? null
    return { raw: record, secretHeaderName, id, transport, endpoint, command, args, protocol, timeoutMs, outputLimitBytes, headers }
  })
}

function argumentLines(value: string): string[] { return value.split(/\r?\n/u).filter(line => line.length > 0) }

function ProtocolSelect({ value, onChange }: { readonly value: 'auto' | 'legacy' | '2026-07-28'; readonly onChange: (value: 'auto' | 'legacy' | '2026-07-28') => void }) {
  return <NativeSelect label="Protocol" value={value} onChange={event => onChange(event.currentTarget.value as 'auto' | 'legacy' | '2026-07-28')}
    data={[{ value: 'auto', label: 'Automatic (starts a probe process)' }, { value: 'legacy', label: 'Legacy initialization' },
      { value: '2026-07-28', label: '2026-07-28' }]} />
}

function parseLspServers(content: string): readonly ParsedLspServer[] {
  const errors: ParseError[] = []
  const parsed: unknown = parseJsonc(content, errors, { allowTrailingComma: true })
  if (typeof parsed !== 'object' || parsed === null) return []
  const servers = (parsed as Record<string, unknown>).lspServers
  if (typeof servers !== 'object' || servers === null) return []
  return Object.entries(servers as Record<string, unknown>).map(([id, value]) => {
    const record = (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>
    const command = typeof record.command === 'string' ? record.command : ''
    const args = Array.isArray(record.args) ? record.args.filter((entry): entry is string => typeof entry === 'string').join('\n') : ''
    const project = typeof record.project === 'string' ? record.project : ''
    const maxFrameBytes = typeof record.maxFrameBytes === 'number' ? String(record.maxFrameBytes) : ''
    const maxBufferBytes = typeof record.maxBufferBytes === 'number' ? String(record.maxBufferBytes) : ''
    const initializationOptions = record.initializationOptions === undefined ? '' : JSON.stringify(record.initializationOptions, null, 2)
    return { id, command, args, project, maxFrameBytes, maxBufferBytes, initializationOptions }
  })
}

function requireRoute(id: string): RouteDefinition {
  const route = ROUTE_BY_ID.get(id)
  if (route === undefined) throw new Error(`Missing ${id} Route Catalog entry.`)
  return route
}

function normalizeError(error: unknown): LensApiError {
  if (error instanceof LensApiError) return error
  return new LensApiError({ message: error instanceof Error ? error.message : 'The operation failed.' })
}
