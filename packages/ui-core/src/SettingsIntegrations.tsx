import { LensApiError, ROUTE_BY_ID, type LensApiClient, type RouteDefinition } from '@lens/api-client'
import type { ConfigDocument, ValidateConfigResponse } from '@lens/contracts-types'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { applyEdits, modify, parse as parseJsonc, type ParseError } from 'jsonc-parser'
import { Plus, Trash2 } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { ErrorDetail } from './RouteRunner.js'

const CONFIG_QUERY_KEY = ['lens-settings', 'config']
const SERVER_ID_PATTERN = /^[a-z0-9][a-z0-9._-]{0,63}$/

interface ParsedMcpHeader {
  readonly name: string
  readonly envName: string
}

interface ParsedMcpServer {
  readonly id: string
  readonly endpoint: string
  readonly timeoutMs: string
  readonly outputLimitBytes: string
  readonly headers: readonly ParsedMcpHeader[]
}

interface ParsedLspServer {
  readonly id: string
  readonly command: string
  readonly args: string
  readonly workspace: string
  readonly maxFrameBytes: string
  readonly maxBufferBytes: string
  readonly initializationOptions: string
}

const formatting = { formattingOptions: { insertSpaces: true, tabSize: 2, eol: '\n' } }

/**
 * Integrations tab (2026-08-21) — configures the two config sections added to the
 * `lens-core` backend alongside its Capability system expansion (8 → 20 entries,
 * verified live): `mcpServers` (real MCP HTTP client, `kind: 'mcp'` Capabilities) and
 * `lspServers` (`kind: 'lsp'`, `lsp_request` Capability). Both are optional
 * `Record<id, config>` maps that start **empty** — unlike Providers/Roles in
 * `SettingsModels.tsx` (fixed pre-existing entries you only edit), this tab needs
 * full add/edit/remove of arbitrarily-named entries, still via the same
 * `CFG-01 → CFG-02 validate → CFG-03 PUT (CAS)` flow.
 *
 * Field scope (per user decision 2026-08-21):
 * - MCP: `endpoint`, `timeoutMs`, `outputLimitBytes` are plain fields; `headers` is a
 *   dynamic add/remove list of header-name → environment-variable-name pairs,
 *   reusing the same `{ env: "VAR" }` `SecretReference` shape `ProviderCard` in
 *   `SettingsModels.tsx` already uses for provider `apiKey`.
 * - LSP: `command`, `workspace`, `maxFrameBytes`, `maxBufferBytes` are plain fields;
 *   `args` is a one-per-line textarea (→ string array); `initializationOptions` is
 *   arbitrary/untyped JSON (`Type.Unknown()` in the real schema, no fixed shape) —
 *   exposed as a raw JSON textarea, parsed and validated client-side before submit
 *   rather than sent to `CFG-02` to fail there.
 *
 * Server IDs are validated client-side against the real schema pattern
 * (`^[a-z0-9][a-z0-9._-]{0,63}$`, ≤64 chars, see `config/schema.ts`
 * `McpServerIdSchema`/`LspServerIdSchema`). This is not just a fail-fast nicety:
 * verified live against the real backend (2026-08-21) that `CFG-02` does **not**
 * actually enforce this pattern on Record keys — a candidate config with an ID like
 * `"Bad ID!"` came back `valid: true` — while it correctly rejects missing required
 * fields and `additionalProperties: false` violations on the same object. This
 * looks like a TypeBox `Type.Record(<pattern-keyed string>, ...)` → JSON Schema gap
 * on the backend (key patterns not translated into enforced `patternProperties`),
 * not something this UI can rely on the server to catch. The client-side check here
 * is therefore the only real enforcement of this constraint today.
 */
export function SettingsIntegrations({ client }: { readonly client: LensApiClient }) {
  const configQuery = useQuery({
    queryKey: CONFIG_QUERY_KEY,
    queryFn: async ({ signal }) => client.request<ConfigDocument>({ route: requireRoute('CFG-01'), signal }),
    meta: { readRoute: '/api/v1/config' }
  })

  if (configQuery.isPending) return <div className="empty-state">Loading configuration…</div>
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
      <p className="settings-intro">
        MCP and LSP servers are optional Capability sources — real registrations of
        <code>kind: &quot;mcp&quot;</code>/<code>kind: &quot;lsp&quot;</code> Capabilities appear in the Tools
        tab&apos;s catalog once configured here. Neither section exists in{' '}
        <code>config/lens.jsonc</code> until you add the first entry.
      </p>

      <h3 className="settings-subheading">MCP Servers</h3>
      {mcpServers.map((server) => (
        <McpServerCard key={server.id} client={client} document={document} server={server} />
      ))}
      <AddMcpServerForm client={client} document={document} existingIds={mcpServers.map((s) => s.id)} />

      <h3 className="settings-subheading">LSP Servers</h3>
      {lspServers.map((server) => (
        <LspServerCard key={server.id} client={client} document={document} server={server} />
      ))}
      <AddLspServerForm client={client} document={document} existingIds={lspServers.map((s) => s.id)} />
    </div>
  )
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
  const [timeoutMs, setTimeoutMs] = useState(server.timeoutMs)
  const [outputLimitBytes, setOutputLimitBytes] = useState(server.outputLimitBytes)
  const [headers, setHeaders] = useState(server.headers)
  useEffect(() => {
    setEndpoint(server.endpoint)
    setTimeoutMs(server.timeoutMs)
    setOutputLimitBytes(server.outputLimitBytes)
    setHeaders(server.headers)
  }, [server])

  const apply = useMutation({
    mutationFn: async (): Promise<ConfigDocument> => writeMcpServer(client, document, server.id, {
      endpoint: endpoint.trim(),
      timeoutMs: timeoutMs.trim(),
      outputLimitBytes: outputLimitBytes.trim(),
      headers
    }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: CONFIG_QUERY_KEY })
  })

  const remove = useMutation({
    mutationFn: async (): Promise<ConfigDocument> => removeEntry(client, document, ['mcpServers', server.id]),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: CONFIG_QUERY_KEY })
  })

  const changed = endpoint !== server.endpoint
    || timeoutMs !== server.timeoutMs
    || outputLimitBytes !== server.outputLimitBytes
    || !sameHeaders(headers, server.headers)
  const invalid = endpoint.trim().length === 0

  return (
    <div className="settings-provider">
      <header>
        <strong>{server.id}</strong>
      </header>
      <label>
        <span>Endpoint</span>
        <input value={endpoint} placeholder="https://mcp.example.com/mcp" onChange={(event) => setEndpoint(event.target.value)} />
      </label>
      <label>
        <span>Timeout (ms, empty = default)</span>
        <input type="number" min={1} value={timeoutMs} onChange={(event) => setTimeoutMs(event.target.value)} />
      </label>
      <label>
        <span>Output limit (bytes, empty = default)</span>
        <input type="number" min={1} value={outputLimitBytes} onChange={(event) => setOutputLimitBytes(event.target.value)} />
      </label>
      <HeaderListEditor headers={headers} onChange={setHeaders} />
      <div className="action-row">
        <button type="button" className="button button--primary" disabled={!changed || invalid || apply.isPending} onClick={() => apply.mutate()}>
          {apply.isPending ? 'Applying…' : 'Apply'}
        </button>
        <button type="button" className="button" disabled={remove.isPending} onClick={() => remove.mutate()}>
          <Trash2 size={14} /> Remove server
        </button>
      </div>
      {apply.error !== null && <ErrorDetail error={normalizeError(apply.error)} />}
      {remove.error !== null && <ErrorDetail error={normalizeError(remove.error)} />}
      {applySuccessNote(apply)}
    </div>
  )
}

function HeaderListEditor({
  headers,
  onChange
}: {
  readonly headers: readonly ParsedMcpHeader[]
  readonly onChange: (headers: readonly ParsedMcpHeader[]) => void
}) {
  return (
    <label>
      <span>Header environment-variable bindings</span>
      <div className="settings-header-list">
        {headers.map((header, index) => (
          <div key={index} className="settings-header-list__row">
            <input
              value={header.name}
              placeholder="Header name (e.g. Authorization)"
              onChange={(event) => onChange(headers.map((entry, entryIndex) => (entryIndex === index ? { ...entry, name: event.target.value } : entry)))}
            />
            <input
              value={header.envName}
              placeholder="Environment variable (e.g. MCP_AUTH_TOKEN)"
              onChange={(event) => onChange(headers.map((entry, entryIndex) => (entryIndex === index ? { ...entry, envName: event.target.value } : entry)))}
            />
            <button type="button" className="icon-button" aria-label="Remove header" title="Remove header" onClick={() => onChange(headers.filter((_entry, entryIndex) => entryIndex !== index))}>
              <Trash2 size={14} />
            </button>
          </div>
        ))}
        <button type="button" className="button" onClick={() => onChange([...headers, { name: '', envName: '' }])}>
          <Plus size={14} /> Add header
        </button>
      </div>
    </label>
  )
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

  const create = useMutation({
    mutationFn: async (): Promise<ConfigDocument> => {
      const trimmedId = id.trim()
      validateServerId(trimmedId, existingIds)
      return writeMcpServer(client, document, trimmedId, { endpoint: endpoint.trim(), timeoutMs: '', outputLimitBytes: '', headers: [] })
    },
    onSuccess: () => {
      setId('')
      setEndpoint('')
      void queryClient.invalidateQueries({ queryKey: CONFIG_QUERY_KEY })
    }
  })

  return (
    <div className="settings-provider settings-provider--new">
      <header><strong>Add MCP server</strong></header>
      <label>
        <span>Server ID</span>
        <input value={id} placeholder="e.g. search-tools" onChange={(event) => setId(event.target.value)} />
      </label>
      <label>
        <span>Endpoint</span>
        <input value={endpoint} placeholder="https://mcp.example.com/mcp" onChange={(event) => setEndpoint(event.target.value)} />
      </label>
      <div className="action-row">
        <button
          type="button"
          className="button button--primary"
          disabled={id.trim().length === 0 || endpoint.trim().length === 0 || create.isPending}
          onClick={() => create.mutate()}
        >
          <Plus size={14} /> {create.isPending ? 'Adding…' : 'Add server'}
        </button>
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
  const [workspace, setWorkspace] = useState(server.workspace)
  const [maxFrameBytes, setMaxFrameBytes] = useState(server.maxFrameBytes)
  const [maxBufferBytes, setMaxBufferBytes] = useState(server.maxBufferBytes)
  const [initializationOptions, setInitializationOptions] = useState(server.initializationOptions)
  useEffect(() => {
    setCommand(server.command)
    setArgs(server.args)
    setWorkspace(server.workspace)
    setMaxFrameBytes(server.maxFrameBytes)
    setMaxBufferBytes(server.maxBufferBytes)
    setInitializationOptions(server.initializationOptions)
  }, [server])

  const apply = useMutation({
    mutationFn: async (): Promise<ConfigDocument> => writeLspServer(client, document, server.id, {
      command: command.trim(),
      args,
      workspace: workspace.trim(),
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
    || workspace !== server.workspace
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
        <input value={command} placeholder="typescript-language-server" onChange={(event) => setCommand(event.target.value)} />
      </label>
      <label>
        <span>Args (one per line)</span>
        <textarea rows={3} value={args} placeholder={'--stdio'} onChange={(event) => setArgs(event.target.value)} />
      </label>
      <label>
        <span>Workspace (empty = default)</span>
        <input value={workspace} onChange={(event) => setWorkspace(event.target.value)} />
      </label>
      <label>
        <span>Max frame bytes (empty = default)</span>
        <input type="number" min={1024} value={maxFrameBytes} onChange={(event) => setMaxFrameBytes(event.target.value)} />
      </label>
      <label>
        <span>Max buffer bytes (empty = default)</span>
        <input type="number" min={4096} value={maxBufferBytes} onChange={(event) => setMaxBufferBytes(event.target.value)} />
      </label>
      <label>
        <span>Initialization options (raw JSON, empty = unset)</span>
        <textarea
          rows={4}
          className="settings-json-input"
          value={initializationOptions}
          placeholder={'{\n  "key": "value"\n}'}
          onChange={(event) => setInitializationOptions(event.target.value)}
        />
      </label>
      <div className="action-row">
        <button type="button" className="button button--primary" disabled={!changed || invalid || apply.isPending} onClick={() => apply.mutate()}>
          {apply.isPending ? 'Applying…' : 'Apply'}
        </button>
        <button type="button" className="button" disabled={remove.isPending} onClick={() => remove.mutate()}>
          <Trash2 size={14} /> Remove server
        </button>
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
        command: command.trim(), args: '', workspace: '', maxFrameBytes: '', maxBufferBytes: '', initializationOptions: ''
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
        <input value={id} placeholder="e.g. typescript" onChange={(event) => setId(event.target.value)} />
      </label>
      <label>
        <span>Command</span>
        <input value={command} placeholder="typescript-language-server" onChange={(event) => setCommand(event.target.value)} />
      </label>
      <div className="action-row">
        <button
          type="button"
          className="button button--primary"
          disabled={id.trim().length === 0 || command.trim().length === 0 || create.isPending}
          onClick={() => create.mutate()}
        >
          <Plus size={14} /> {create.isPending ? 'Adding…' : 'Add server'}
        </button>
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
  fields: { readonly endpoint: string; readonly timeoutMs: string; readonly outputLimitBytes: string; readonly headers: readonly ParsedMcpHeader[] }
): Promise<ConfigDocument> {
  if (fields.endpoint.length === 0) throw new LensApiError({ message: 'An endpoint is required.', code: 'CLIENT_INPUT_INVALID' })
  const value: Record<string, unknown> = { endpoint: fields.endpoint }
  const timeoutMs = Number.parseInt(fields.timeoutMs, 10)
  if (Number.isInteger(timeoutMs) && timeoutMs > 0) value.timeoutMs = timeoutMs
  const outputLimitBytes = Number.parseInt(fields.outputLimitBytes, 10)
  if (Number.isInteger(outputLimitBytes) && outputLimitBytes > 0) value.outputLimitBytes = outputLimitBytes
  const validHeaders = fields.headers.filter((header) => header.name.trim().length > 0 && header.envName.trim().length > 0)
  if (validHeaders.length > 0) {
    value.headers = Object.fromEntries(validHeaders.map((header) => [header.name.trim(), { env: header.envName.trim() }]))
  }
  return writeConfigValue(client, document, ['mcpServers', id], value)
}

async function writeLspServer(
  client: LensApiClient,
  document: ConfigDocument,
  id: string,
  fields: {
    readonly command: string
    readonly args: string
    readonly workspace: string
    readonly maxFrameBytes: string
    readonly maxBufferBytes: string
    readonly initializationOptions: string
  }
): Promise<ConfigDocument> {
  if (fields.command.length === 0) throw new LensApiError({ message: 'A command is required.', code: 'CLIENT_INPUT_INVALID' })
  const value: Record<string, unknown> = { command: fields.command }
  const argList = fields.args.split('\n').map((entry) => entry.trim()).filter((entry) => entry.length > 0)
  if (argList.length > 0) value.args = argList
  if (fields.workspace.length > 0) value.workspace = fields.workspace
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
  const validation = await client.request<ValidateConfigResponse>({ route: requireRoute('CFG-02'), body: { content: nextContent } })
  if (!validation.data.valid) {
    throw new LensApiError({
      message: 'The updated configuration failed validation.',
      code: 'CONFIG_INVALID',
      details: { errors: validation.data.errors }
    })
  }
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

function sameHeaders(left: readonly ParsedMcpHeader[], right: readonly ParsedMcpHeader[]): boolean {
  if (left.length !== right.length) return false
  return left.every((header, index) => header.name === right[index]?.name && header.envName === right[index]?.envName)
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
    const timeoutMs = typeof record.timeoutMs === 'number' ? String(record.timeoutMs) : ''
    const outputLimitBytes = typeof record.outputLimitBytes === 'number' ? String(record.outputLimitBytes) : ''
    const headersRecord = (typeof record.headers === 'object' && record.headers !== null ? record.headers : {}) as Record<string, unknown>
    const headers = Object.entries(headersRecord).map(([name, secret]) => {
      const secretRecord = (typeof secret === 'object' && secret !== null ? secret : {}) as Record<string, unknown>
      const envName = typeof secretRecord.env === 'string' ? secretRecord.env : (typeof secret === 'string' ? secret : '')
      return { name, envName }
    })
    return { id, endpoint, timeoutMs, outputLimitBytes, headers }
  })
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
    const workspace = typeof record.workspace === 'string' ? record.workspace : ''
    const maxFrameBytes = typeof record.maxFrameBytes === 'number' ? String(record.maxFrameBytes) : ''
    const maxBufferBytes = typeof record.maxBufferBytes === 'number' ? String(record.maxBufferBytes) : ''
    const initializationOptions = record.initializationOptions === undefined ? '' : JSON.stringify(record.initializationOptions, null, 2)
    return { id, command, args, workspace, maxFrameBytes, maxBufferBytes, initializationOptions }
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
