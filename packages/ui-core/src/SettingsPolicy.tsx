import { LensApiError, ROUTE_BY_ID, type LensApiClient, type RouteDefinition } from '@lens/api-client'
import type { CapabilityCatalogEntry, ConfigDocument } from '@lens/contracts-types'
import { ActionIcon, Badge, Button, Code, Input, Table, Tooltip } from '@mantine/core'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { applyEdits, modify, parse as parseJsonc, type ParseError } from 'jsonc-parser'
import { Plus, Trash2, X } from 'lucide-react'
import { useEffect, useState, type CSSProperties } from 'react'
import { useCapabilityCatalog } from './capability-catalog.js'
import { LoadingState } from './presentation.js'
import { ResizeHandle, ResizableSplit, useResizableSize } from './ResizableSplit.js'
import { ErrorDetail } from './RouteRunner.js'
import { ConfigWarnings } from './config-diagnostics.js'

const CONFIG_QUERY_KEY = ['lens-settings', 'config']
const CONFIG_OPTIONS_QUERY_KEY = ['lens-settings', 'config-options']
const FORMATTING = { formattingOptions: { insertSpaces: true, tabSize: 2, eol: '\n' } } as const
const POLICY_VALUES = ['read_only', 'project_write', 'external', 'ask', 'auto_approve'] as const
type PolicyValue = (typeof POLICY_VALUES)[number]

interface ParsedPolicyPreset {
  readonly id: string
  readonly capabilities: Readonly<Record<string, PolicyValue>>
}

export function SettingsPolicy({ client }: { readonly client: LensApiClient }) {
  const queryClient = useQueryClient()
  const configQuery = useQuery({
    queryKey: CONFIG_QUERY_KEY,
    queryFn: async ({ signal }) => client.request<ConfigDocument>({ route: requireRoute('CFG-01'), signal }),
    meta: { readRoute: '/api/v1/config' }
  })
  const catalogQuery = useCapabilityCatalog(client)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [newPreset, setNewPreset] = useState('')
  const capabilityColumn = useResizableSize({
    direction: 'horizontal',
    initialSize: 280,
    minSize: 192,
    maxSize: 480,
    storageKey: 'settings-policy-capability-column-v2'
  })
  const document = configQuery.data?.data
  const presets = document?.content_omitted || document?.content === null || document === undefined
    ? []
    : parsePolicyPresets(document.content)
  const activeId = presets.some((preset) => preset.id === selectedId) ? selectedId : presets[0]?.id ?? null
  const activePreset = presets.find((preset) => preset.id === activeId)
  const capabilities = catalogQuery.data?.data.items ?? []
  const policyCapabilities = capabilities.filter((capability) => capability.kind !== 'command')
  const commandCapabilities = capabilities.filter((capability) => capability.kind === 'command')

  useEffect(() => {
    if (activeId !== selectedId) setSelectedId(activeId)
  }, [activeId, selectedId])

  const updatePolicy = useMutation({
    mutationFn: async (input: { readonly capabilityId: string; readonly value: PolicyValue | null }): Promise<ConfigDocument> => {
      if (document === undefined) throw new Error('Configuration is unavailable.')
      return writePolicyValue(client, document, activePreset?.id ?? '', input.capabilityId, input.value)
    },
    onSuccess: () => invalidateConfig(queryClient)
  })
  const addPreset = useMutation({
    mutationFn: async (id: string): Promise<ConfigDocument> => {
      if (document === undefined) throw new Error('Configuration is unavailable.')
      const trimmedId = id.trim()
      if (trimmedId.length === 0) throw inputError('A policy preset name is required.')
      if (presets.some((preset) => preset.id === trimmedId)) throw inputError(`Policy preset "${trimmedId}" already exists.`)
      return writeConfigValue(client, document, ['policyPresets', trimmedId], { capabilities: {} })
    },
    onSuccess: (_data, id) => {
      setNewPreset('')
      setSelectedId(id.trim())
      void invalidateConfig(queryClient)
    }
  })
  const removePreset = useMutation({
    mutationFn: async (id: string): Promise<ConfigDocument> => {
      if (document === undefined) throw new Error('Configuration is unavailable.')
      return removeConfigValue(client, document, ['policyPresets', id])
    },
    onSuccess: () => void invalidateConfig(queryClient)
  })

  if (configQuery.isPending || catalogQuery.isPending) return <LoadingState>Loading capability policies…</LoadingState>
  if (configQuery.error) return <ErrorDetail error={normalizeError(configQuery.error)} />
  if (catalogQuery.error) return <ErrorDetail error={normalizeError(catalogQuery.error)} />
  if (document === undefined || document.content_omitted || document.content === null) {
    return <div className="settings-section"><p className="settings-intro">The configuration file is too large to edit inline.</p></div>
  }

  return (
    <div className="settings-section settings-policy-page">
      <header className="settings-page-header">
        <div>
          <span className="settings-kicker">Capability access</span>
          <h2>Policy</h2>
          <p className="settings-intro">Choose one policy level for each capability in the selected preset. Empty cells mean the capability is not provided to the LLM.</p>
        </div>
      </header>

      <ConfigWarnings document={document} />

      <div className="settings-subheading-row">
        <div>
          <h3>Policy presets</h3>
          <p className="settings-note">Agent and Subagent Profiles reference a named preset. The five columns below are Policy values inside that preset, not preset names.</p>
        </div>
        <div className="settings-policy-add">
          <Input aria-label="New policy preset name" placeholder="New preset name" value={newPreset} onChange={(event) => setNewPreset(event.target.value)} />
          <Button type="button" leftSection={<Plus size={14} />} disabled={addPreset.isPending || newPreset.trim().length === 0} onClick={() => addPreset.mutate(newPreset)}>
            {addPreset.isPending ? 'Adding…' : 'Add preset'}
          </Button>
        </div>
      </div>

      {presets.length === 0 && <p className="settings-note">No policy presets are configured.</p>}
      {presets.length > 0 && <ResizableSplit className="settings-policy-layout" initialSize={224} minSize={176} maxSize={360} storageKey="settings-policy-presets-v2">
        <aside className="settings-provider-list" aria-label="Policy presets">
          {presets.map((preset) => (
            <button className={preset.id === activeId ? 'settings-provider-link is-active' : 'settings-provider-link'} key={preset.id} type="button" onClick={() => setSelectedId(preset.id)}>
              <span>{preset.id}</span>
              <small>{Object.keys(preset.capabilities).length} configured</small>
            </button>
          ))}
        </aside>
        <section className="settings-policy-editor">
          {activePreset !== undefined && <>
            <header className="settings-policy-editor__header">
              <div><span className="settings-kicker">Selected preset</span><strong>{activePreset.id}</strong></div>
              <Tooltip label="Removing a preset referenced by an Agent or Subagent role will be rejected by config validation.">
                <ActionIcon aria-label="Remove policy preset" color="red" variant="subtle" disabled={removePreset.isPending} onClick={() => removePreset.mutate(activePreset.id)}><Trash2 size={15} /></ActionIcon>
              </Tooltip>
            </header>
            <p className="settings-note">Command capabilities are shown below in <Code>slash_command_list</Code>; they are invoked through <Code>slash_command_run</Code> instead of appearing as ordinary capability rows.</p>
            <div className="settings-policy-table-scroll">
              <div
                className="settings-policy-table-canvas"
                style={{ '--policy-capability-column-size': `${capabilityColumn.size}px` } as CSSProperties}
              >
                <Table className="settings-policy-table" highlightOnHover striped>
                <colgroup>
                  <col style={{ width: `${capabilityColumn.size}px` }} />
                  <col style={{ width: '7rem' }} />
                  {POLICY_VALUES.map((value) => <col key={value} style={{ width: '7rem' }} />)}
                </colgroup>
                <Table.Thead>
                  <tr><th>Capability</th><th>Kind</th>{POLICY_VALUES.map((value) => <th key={value}>{value}</th>)}</tr>
                </Table.Thead>
                <Table.Tbody>
                  {policyCapabilities.map((capability) => (
                    <PolicyRow
                      key={capability.capability_id}
                      capability={capability}
                      selected={activePreset.capabilities[capability.capability_id]}
                      disabled={updatePolicy.isPending}
                      onChange={(value) => updatePolicy.mutate({ capabilityId: capability.capability_id, value })}
                    />
                  ))}
                </Table.Tbody>
                </Table>
                <ResizeHandle className="settings-policy-table__handle" direction="horizontal" label="Resize capability column" {...capabilityColumn} />
              </div>
            </div>
          </>}
          <CommandPolicyList client={client} commands={commandCapabilities} />
        </section>
      </ResizableSplit>}

      {addPreset.error !== null && <ErrorDetail error={normalizeError(addPreset.error)} />}
      {removePreset.error !== null && <ErrorDetail error={normalizeError(removePreset.error)} />}
      {updatePolicy.error !== null && <ErrorDetail error={normalizeError(updatePolicy.error)} />}
    </div>
  )
}

function CommandPolicyList({ client, commands }: { readonly client: LensApiClient; readonly commands: readonly CapabilityCatalogEntry[] }) {
  return (
    <section className="settings-command-list" aria-labelledby="slash-command-list-heading">
      <div className="settings-subheading-row">
        <div>
          <h3 id="slash-command-list-heading"><Code>slash_command_list</Code></h3>
          <p className="settings-note">Command capabilities are listed here with their model-facing schema and description. Execution uses <Code>slash_command_run</Code>.</p>
        </div>
        <Badge variant="light">{commands.length} commands</Badge>
      </div>
      {commands.length === 0 ? <p className="settings-note">No command capabilities are registered.</p> : (
        <div className="settings-command-list__items">
          {commands.map((command) => <CommandPolicyDetail key={command.capability_id} client={client} command={command} />)}
        </div>
      )}
    </section>
  )
}

function CommandPolicyDetail({ client, command }: { readonly client: LensApiClient; readonly command: CapabilityCatalogEntry }) {
  const detailQuery = useQuery({
    queryKey: ['lens-settings', 'capability-detail', command.capability_id],
    queryFn: async ({ signal }) => client.request<CapabilityDetail>({
      route: requireRoute('CORE-13'),
      path: { capability_id: command.capability_id },
      signal
    }),
    meta: { readRoute: `/api/v1/capabilities/${command.capability_id}` }
  })
  const detail = detailQuery.data?.data

  return (
    <article className="settings-command-list__item">
      <header>
        <div><strong>{command.name}</strong><Code>{command.capability_id}</Code></div>
        <Badge variant="light">command</Badge>
      </header>
      <p>{detail?.short_description ?? command.short_description}</p>
      {detailQuery.isPending && <p className="settings-note">Loading command schema…</p>}
      {detailQuery.error !== null && <p className="settings-note">Command detail unavailable: {normalizeError(detailQuery.error).message}</p>}
      {detail !== undefined && (
        <div className="settings-command-list__schemas">
          <div><span>Input schema</span><pre>{formatSchema(detail.input_schema)}</pre></div>
          <div><span>Output schema</span><pre>{formatSchema(detail.output_schema)}</pre></div>
        </div>
      )}
    </article>
  )
}

function PolicyRow({
  capability,
  selected,
  disabled,
  onChange
}: {
  readonly capability: CapabilityCatalogEntry
  readonly selected: PolicyValue | undefined
  readonly disabled: boolean
  readonly onChange: (value: PolicyValue | null) => void
}) {
  return (
    <tr>
      <td>
        <div className="settings-policy-capability">
          <strong>{capability.name}</strong>
          <Code>{capability.capability_id}</Code>
          <small>{capability.short_description}</small>
          {selected !== undefined && <Tooltip label="Clear policy"><ActionIcon aria-label={`Clear policy for ${capability.capability_id}`} size="xs" variant="subtle" onClick={() => onChange(null)}><X size={13} /></ActionIcon></Tooltip>}
        </div>
      </td>
      <td><Badge variant="light">{capability.kind}</Badge></td>
      {POLICY_VALUES.map((value) => (
        <td className="settings-policy-choice" key={value}>
          <input
            aria-label={`${capability.capability_id}: ${value}`}
            checked={selected === value}
            disabled={disabled}
            name={`policy-${capability.capability_id}`}
            type="radio"
            onChange={() => onChange(value)}
          />
        </td>
      ))}
    </tr>
  )
}

function parsePolicyPresets(content: string): readonly ParsedPolicyPreset[] {
  const errors: ParseError[] = []
  const parsed: unknown = parseJsonc(content, errors, { allowTrailingComma: true })
  if (!isRecord(parsed) || !isRecord(parsed.policyPresets)) return []
  return Object.entries(parsed.policyPresets).flatMap(([id, value]) => {
    if (!isRecord(value) || !isRecord(value.capabilities)) return [{ id, capabilities: {} }]
    const capabilities = Object.fromEntries(Object.entries(value.capabilities).filter((entry): entry is [string, PolicyValue] => isPolicyValue(entry[1])))
    return [{ id, capabilities }]
  })
}

async function writePolicyValue(client: LensApiClient, document: ConfigDocument, presetId: string, capabilityId: string, value: PolicyValue | null): Promise<ConfigDocument> {
  if (presetId.length === 0) throw new Error('A policy preset is not selected.')
  return writeConfigValue(client, document, ['policyPresets', presetId, 'capabilities', capabilityId], value)
}

async function writeConfigValue(client: LensApiClient, document: ConfigDocument, path: readonly (string | number)[], value: unknown): Promise<ConfigDocument> {
  if (document.content === null) throw new Error('Config content is unavailable.')
  const nextContent = applyEdits(document.content, modify(document.content, [...path], value === null ? undefined : value, FORMATTING))
  return validateAndWrite(client, document, nextContent)
}

async function removeConfigValue(client: LensApiClient, document: ConfigDocument, path: readonly (string | number)[]): Promise<ConfigDocument> {
  if (document.content === null) throw new Error('Config content is unavailable.')
  return validateAndWrite(client, document, applyEdits(document.content, modify(document.content, [...path], undefined, FORMATTING)))
}

async function validateAndWrite(client: LensApiClient, document: ConfigDocument, nextContent: string): Promise<ConfigDocument> {
  const response = await client.request<ConfigDocument>({ route: requireRoute('CFG-03'), body: { content: nextContent, expected_file_digest: document.file_digest } })
  return response.data
}

async function invalidateConfig(queryClient: ReturnType<typeof useQueryClient>): Promise<void> {
  await queryClient.invalidateQueries({ queryKey: CONFIG_QUERY_KEY })
  await queryClient.invalidateQueries({ queryKey: CONFIG_OPTIONS_QUERY_KEY })
}

function isPolicyValue(value: unknown): value is PolicyValue {
  return typeof value === 'string' && (POLICY_VALUES as readonly string[]).includes(value)
}

function formatSchema(value: unknown): string {
  if (value === null || value === undefined) return 'No schema declared.'
  try {
    return JSON.stringify(value, null, 2)
  } catch {
    return 'Schema unavailable.'
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function inputError(message: string): LensApiError {
  return new LensApiError({ message, code: 'CLIENT_INPUT_INVALID' })
}

function requireRoute(id: string): RouteDefinition {
  const route = ROUTE_BY_ID.get(id)
  if (route === undefined) throw new Error(`Missing ${id} Route catalog entry.`)
  return route
}

function normalizeError(error: unknown): LensApiError {
  return error instanceof LensApiError ? error : new LensApiError({ message: error instanceof Error ? error.message : 'The operation failed.' })
}

interface CapabilityDetail extends CapabilityCatalogEntry {
  readonly effect_scope: string
  readonly input_schema: unknown | null
  readonly output_schema: unknown | null
}
