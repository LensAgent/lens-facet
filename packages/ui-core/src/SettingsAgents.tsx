import { LensApiError, ROUTE_BY_ID, type LensApiClient, type RouteDefinition } from '@lens/api-client'
import type { ConfigDocument, ConfigOptions } from '@lens/contracts-types'
import { Badge, Button, Input, NativeSelect } from '@mantine/core'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { applyEdits, modify, parse as parseJsonc, type ParseError } from 'jsonc-parser'
import { Plus, Save, Trash2, UserRound } from 'lucide-react'
import { useEffect, useState } from 'react'
import { EmptyState, LoadingState } from './presentation.js'
import { ResizableSplit } from './ResizableSplit.js'
import { ErrorDetail } from './RouteRunner.js'

const CONFIG_QUERY_KEY = ['lens-settings', 'config']
const CONFIG_OPTIONS_QUERY_KEY = ['lens-settings', 'config-options']
const FORMATTING = { formattingOptions: { insertSpaces: true, tabSize: 2, eol: '\n' } } as const
const PROFILE_ID_PATTERN = /^[a-z0-9][a-z0-9._-]{0,127}$/u

interface ParsedAgentProfile {
  readonly id: string
  readonly raw: Record<string, unknown>
  readonly role: 'agent' | 'subagent'
  readonly model: string
  readonly effort: string
  readonly policyPreset: string | null
  readonly capabilities: readonly string[]
  readonly contextStrategy: string | null
  readonly retryMaxAttempts: number
  readonly fallback: readonly string[]
}

interface ParsedRuntimeRole {
  readonly role: 'agent' | 'subagent' | 'compactor' | 'auto-review'
  readonly model: string
  readonly effort: string
  readonly policyPreset: string | null
  readonly capabilities: readonly string[]
  readonly contextStrategy: string | null
  readonly retryMaxAttempts: number
  readonly fallback: readonly string[]
}

export function SettingsAgents({ client }: { readonly client: LensApiClient }) {
  const configQuery = useQuery({
    queryKey: CONFIG_QUERY_KEY,
    queryFn: async ({ signal }) => client.request<ConfigDocument>({ route: requireRoute('CFG-01'), signal }),
    meta: { readRoute: '/api/v1/config' }
  })
  const optionsQuery = useQuery({
    queryKey: CONFIG_OPTIONS_QUERY_KEY,
    queryFn: async ({ signal }) => client.request<ConfigOptions>({ route: requireRoute('CORE-15'), signal }),
    meta: { readRoute: '/api/v1/config/options' }
  })
  const [adding, setAdding] = useState(false)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const document = configQuery.data?.data
  const profiles = document?.content_omitted || document?.content === null || document === undefined
    ? []
    : parseProfiles(document.content)
  const roles = document?.content_omitted || document?.content === null || document === undefined
    ? []
    : parseRuntimeRoles(document.content)
  const activeId = profiles.some((profile) => profile.id === selectedId) ? selectedId : profiles[0]?.id ?? null
  const active = profiles.find((profile) => profile.id === activeId)
  const options = optionsQuery.data?.data

  useEffect(() => {
    if (activeId !== selectedId) setSelectedId(activeId)
  }, [activeId, selectedId])

  if (configQuery.isPending) return <LoadingState>Loading Agent Profiles…</LoadingState>
  if (configQuery.error) return <ErrorDetail error={normalizeError(configQuery.error)} />
  if (document === undefined || document.content_omitted || document.content === null) {
    return <div className="settings-section"><p className="settings-intro">The configuration file is too large to edit inline.</p></div>
  }

  return (
    <div className="settings-section settings-agents-page">
      <header className="settings-page-header">
        <div>
          <span className="settings-kicker">Agent behavior</span>
          <h2>Agent Profiles</h2>
          <p className="settings-intro">Reusable creation templates for Root Agents and Subagents. Existing Agents keep the values captured when they were created.</p>
        </div>
        <Button type="button" leftSection={<Plus size={15} />} onClick={() => setAdding((value) => !value)}>Add profile</Button>
      </header>
      {adding && <AgentProfileEditor client={client} document={document} options={options} onSaved={(id) => { setAdding(false); setSelectedId(id) }} />}
      <section className="settings-agent-defaults">
        <div className="settings-subheading-row"><div><span className="settings-kicker">Built-in templates</span><h3>Default roles</h3></div><span className="settings-note">Applied when no Agent Profile is selected.</span></div>
        {roles.map((role) => <RuntimeRoleEditor key={role.role} client={client} document={document} role={role} options={options} />)}
      </section>
      {profiles.length === 0 && !adding ? (
        <EmptyState>No Agent Profiles are configured. The fixed Agent and Subagent defaults remain available.</EmptyState>
      ) : (
        <ResizableSplit className="settings-profile-layout" initialSize={224} minSize={176} maxSize={360} storageKey="settings-agent-profiles-v2">
          <aside className="settings-provider-list" aria-label="Agent Profiles">
            <div className="settings-subheading-row"><h3>Profiles</h3><Badge variant="light">{profiles.length}</Badge></div>
            {profiles.map((profile) => (
              <button className={profile.id === activeId ? 'settings-provider-link is-active' : 'settings-provider-link'} key={profile.id} type="button" onClick={() => { setAdding(false); setSelectedId(profile.id) }}>
                <span><UserRound size={15} /><strong>{profile.id}</strong></span>
                <small>{profile.role} · {profile.model}</small>
              </button>
            ))}
          </aside>
          {active !== undefined && <AgentProfileEditor client={client} document={document} profile={active} options={options} onSaved={() => undefined} />}
        </ResizableSplit>
      )}
    </div>
  )
}

function RuntimeRoleEditor({ client, document, role, options }: { readonly client: LensApiClient; readonly document: ConfigDocument; readonly role: ParsedRuntimeRole; readonly options: ConfigOptions | undefined }) {
  const queryClient = useQueryClient()
  const [model, setModel] = useState(role.model)
  const [effort, setEffort] = useState(role.effort)
  const [policyPreset, setPolicyPreset] = useState(role.policyPreset ?? '')
  const [capabilities, setCapabilities] = useState(role.capabilities.join(', '))
  const [contextStrategy, setContextStrategy] = useState(role.contextStrategy ?? '')
  const [retryMaxAttempts, setRetryMaxAttempts] = useState(String(role.retryMaxAttempts))
  const [fallback, setFallback] = useState(role.fallback.join(', '))
  useEffect(() => {
    setModel(role.model)
    setEffort(role.effort)
    setPolicyPreset(role.policyPreset ?? '')
    setCapabilities(role.capabilities.join(', '))
    setContextStrategy(role.contextStrategy ?? '')
    setRetryMaxAttempts(String(role.retryMaxAttempts))
    setFallback(role.fallback.join(', '))
  }, [role])
  const selectedModel = options?.models.find((entry) => entry.model_reference === model)
  const allowedEfforts = selectedModel?.allowed_reasoning_efforts ?? []
  const lockedPolicy = role.role === 'compactor' || role.role === 'auto-review'
  const lockedCapabilities = lockedPolicy
  const lockedContext = role.role === 'agent' || role.role === 'subagent' || role.role === 'compactor'
  const apply = useMutation({
    mutationFn: async (): Promise<ConfigDocument> => {
      const retry = Number.parseInt(retryMaxAttempts, 10)
      if (!Number.isSafeInteger(retry) || retry < 1) throw inputError('Retry max attempts must be a positive integer.')
      const nextPolicy = lockedPolicy ? null : policyPreset.trim().length === 0 ? null : policyPreset.trim()
      if ((role.role === 'agent' || role.role === 'subagent') && nextPolicy === null) throw inputError('Agent and Subagent roles require a Policy preset.')
      const nextContext = lockedContext ? 'default' : contextStrategy.trim().length === 0 ? null : contextStrategy.trim()
      const content = document.content
      if (content === null) throw new Error('Config content is unavailable.')
      let nextContent = content
      nextContent = applyEdits(nextContent, modify(nextContent, ['roles', role.role, 'model'], model.trim(), FORMATTING))
      nextContent = applyEdits(nextContent, modify(nextContent, ['roles', role.role, 'modelReasoningEffort'], effort.trim(), FORMATTING))
      nextContent = applyEdits(nextContent, modify(nextContent, ['roles', role.role, 'policyPreset'], nextPolicy, FORMATTING))
      nextContent = applyEdits(nextContent, modify(nextContent, ['roles', role.role, 'capabilities'], lockedCapabilities ? [] : commaList(capabilities), FORMATTING))
      nextContent = applyEdits(nextContent, modify(nextContent, ['roles', role.role, 'contextStrategy'], nextContext, FORMATTING))
      nextContent = applyEdits(nextContent, modify(nextContent, ['roles', role.role, 'providerRouting'], { retryMaxAttempts: retry, fallback: commaList(fallback) }, FORMATTING))
      return validateAndWrite(client, document, nextContent)
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: CONFIG_QUERY_KEY })
      void queryClient.invalidateQueries({ queryKey: CONFIG_OPTIONS_QUERY_KEY })
    }
  })
  return (
    <article className="settings-provider settings-role-editor">
      <header><div><span className="settings-kicker">Runtime Role</span><strong>{role.role}</strong></div><code>{model}</code></header>
      <div className="settings-form-grid">
        <label><span>Model</span><NativeSelect value={model} onChange={(event) => { const next = event.target.value; setModel(next); const entry = options?.models.find((candidate) => candidate.model_reference === next); if (entry !== undefined && !entry.allowed_reasoning_efforts.includes(effort)) setEffort(entry.default_reasoning_effort) }}><option value={model}>{model}</option>{(options?.models ?? []).filter((entry) => entry.model_reference !== model).map((entry) => <option key={entry.model_reference} value={entry.model_reference}>{entry.model_reference}</option>)}</NativeSelect></label>
        <label><span>Reasoning effort</span><NativeSelect value={effort} onChange={(event) => setEffort(event.target.value)} disabled={allowedEfforts.length === 0}>{effort.length > 0 && !allowedEfforts.includes(effort) && <option value={effort}>{effort} (current)</option>}{allowedEfforts.map((entry) => <option key={entry} value={entry}>{entry}</option>)}</NativeSelect></label>
        <label><span>Policy preset{lockedPolicy ? ' (v1 requires empty)' : ''}</span><NativeSelect value={lockedPolicy ? '' : policyPreset} disabled={lockedPolicy} onChange={(event) => setPolicyPreset(event.target.value)}><option value="">{lockedPolicy ? '(none)' : '(select a preset)'}</option>{(options?.policy_presets ?? []).map((entry) => <option key={entry.name} value={entry.name}>{entry.name}</option>)}</NativeSelect></label>
        <label><span>Provider retry max attempts</span><Input type="number" min={1} value={retryMaxAttempts} onChange={(event) => setRetryMaxAttempts(event.target.value)} /></label>
      </div>
      <label><span>Capabilities{lockedCapabilities ? ' (v1 requires empty)' : ''}</span><Input disabled={lockedCapabilities} value={lockedCapabilities ? '' : capabilities} placeholder="Comma-separated capability IDs" onChange={(event) => setCapabilities(event.target.value)} /></label>
      <label><span>Context strategy{lockedContext ? ' (v1 requires default)' : ''}</span><Input disabled={lockedContext} value={lockedContext ? 'default' : contextStrategy} placeholder="default" onChange={(event) => setContextStrategy(event.target.value)} /></label>
      <label><span>Fallback models</span><Input value={fallback} placeholder="provider/model, provider/backup-model" onChange={(event) => setFallback(event.target.value)} /></label>
      <div className="action-row"><Button type="button" leftSection={<Save size={15} />} disabled={apply.isPending} onClick={() => apply.mutate()}>{apply.isPending ? 'Saving…' : 'Save role'}</Button></div>
      {apply.error !== null && <ErrorDetail error={normalizeError(apply.error)} />}
      {apply.isSuccess && <p className="settings-note">Saved. New Agents use this role when no matching Profile is selected.</p>}
    </article>
  )
}

function AgentProfileEditor({
  client,
  document,
  profile,
  options,
  onSaved
}: {
  readonly client: LensApiClient
  readonly document: ConfigDocument
  readonly profile?: ParsedAgentProfile
  readonly options: ConfigOptions | undefined
  readonly onSaved: (id: string) => void
}) {
  const queryClient = useQueryClient()
  const isNew = profile === undefined
  const [id, setId] = useState(profile?.id ?? '')
  const [role, setRole] = useState<'agent' | 'subagent'>(profile?.role ?? 'agent')
  const [model, setModel] = useState(profile?.model ?? options?.models[0]?.model_reference ?? '')
  const [effort, setEffort] = useState(profile?.effort ?? 'medium')
  const [policyPreset, setPolicyPreset] = useState(profile?.policyPreset ?? '')
  const [capabilities, setCapabilities] = useState(profile?.capabilities.join(', ') ?? '')
  const [retryMaxAttempts, setRetryMaxAttempts] = useState(String(profile?.retryMaxAttempts ?? 2))
  const [fallback, setFallback] = useState(profile?.fallback.join(', ') ?? '')
  useEffect(() => {
    setId(profile?.id ?? '')
    setRole(profile?.role ?? 'agent')
    setModel(profile?.model ?? options?.models[0]?.model_reference ?? '')
    setEffort(profile?.effort ?? 'medium')
    setPolicyPreset(profile?.policyPreset ?? '')
    setCapabilities(profile?.capabilities.join(', ') ?? '')
    setRetryMaxAttempts(String(profile?.retryMaxAttempts ?? 2))
    setFallback(profile?.fallback.join(', ') ?? '')
  }, [options, profile])

  const selectedModel = options?.models.find((entry) => entry.model_reference === model)
  const allowedEfforts = selectedModel?.allowed_reasoning_efforts ?? ['low', 'medium', 'high']
  useEffect(() => {
    if (!allowedEfforts.includes(effort) && allowedEfforts[0] !== undefined) setEffort(allowedEfforts[0])
  }, [allowedEfforts, effort])

  const apply = useMutation({
    mutationFn: async (): Promise<ConfigDocument> => {
      const profileId = id.trim()
      if (!PROFILE_ID_PATTERN.test(profileId)) throw inputError('Profile ID must use lowercase letters, digits, dot, underscore, or hyphen.')
      if (model.trim().length === 0) throw inputError('A model reference is required.')
      const retry = Number.parseInt(retryMaxAttempts, 10)
      if (!Number.isSafeInteger(retry) || retry < 1) throw inputError('Retry max attempts must be a positive integer.')
      if (policyPreset.trim().length === 0) throw inputError('Choose a Policy preset for an Agent Profile.')
      if (isNew && parseProfiles(document.content ?? '').some((entry) => entry.id === profileId)) throw inputError(`Profile "${profileId}" already exists.`)
      const value = {
        ...(profile?.raw ?? {}),
        role,
        model: model.trim(),
        modelReasoningEffort: effort,
        policyPreset: policyPreset.trim(),
        capabilities: commaList(capabilities),
        contextStrategy: 'default',
        providerRouting: { retryMaxAttempts: retry, fallback: commaList(fallback) }
      }
      return writeConfigValue(client, document, ['agentProfiles', profileId], value, profile?.id)
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: CONFIG_QUERY_KEY })
      void queryClient.invalidateQueries({ queryKey: CONFIG_OPTIONS_QUERY_KEY })
      onSaved(id.trim())
    }
  })
  const remove = useMutation({
    mutationFn: async (): Promise<ConfigDocument> => removeConfigValue(client, document, ['agentProfiles', profile?.id ?? '']),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: CONFIG_QUERY_KEY })
      void queryClient.invalidateQueries({ queryKey: CONFIG_OPTIONS_QUERY_KEY })
    }
  })

  return (
    <article className={isNew ? 'settings-provider settings-provider--new settings-profile-editor' : 'settings-provider settings-profile-editor'}>
      <header><div><span className="settings-kicker">{isNew ? 'New profile' : 'Agent Profile'}</span><strong>{isNew ? 'Add Agent Profile' : profile?.id}</strong></div><Badge variant="light">{role}</Badge></header>
      <div className="settings-form-grid">
        <label><span>Profile ID</span><Input disabled={!isNew} value={id} placeholder="coding-agent" onChange={(event) => setId(event.target.value)} /></label>
        <label><span>Agent type</span><NativeSelect value={role} onChange={(event) => setRole(event.target.value as 'agent' | 'subagent')}><option value="agent">Root Agent</option><option value="subagent">Subagent</option></NativeSelect></label>
        <label><span>Model</span><NativeSelect value={model} onChange={(event) => { setModel(event.target.value) }}><option value="">Select a model</option>{(options?.models ?? []).map((entry) => <option key={entry.model_reference} value={entry.model_reference}>{entry.model_reference}</option>)}</NativeSelect></label>
        <label><span>Reasoning effort</span><NativeSelect value={effort} onChange={(event) => setEffort(event.target.value)}>{allowedEfforts.map((entry) => <option key={entry} value={entry}>{entry}</option>)}</NativeSelect></label>
        <label><span>Policy preset</span><NativeSelect value={policyPreset} onChange={(event) => setPolicyPreset(event.target.value)}><option value="">Select a preset</option>{(options?.policy_presets ?? []).map((entry) => <option key={entry.name} value={entry.name}>{entry.name}</option>)}</NativeSelect></label>
        <label><span>Provider retry max attempts</span><Input type="number" min={1} value={retryMaxAttempts} onChange={(event) => setRetryMaxAttempts(event.target.value)} /></label>
      </div>
      <label><span>Assigned capabilities</span><Input value={capabilities} placeholder="Comma-separated capability IDs" onChange={(event) => setCapabilities(event.target.value)} /></label>
      <label><span>Fallback models</span><Input value={fallback} placeholder="provider/model, provider/backup-model" onChange={(event) => setFallback(event.target.value)} /></label>
      <p className="settings-note">Context strategy is fixed to <code>default</code> in v1. Profile values are validated before the file is written.</p>
      <div className="action-row"><Button type="button" leftSection={<Save size={15} />} disabled={apply.isPending} onClick={() => apply.mutate()}>{apply.isPending ? 'Saving…' : 'Save profile'}</Button>{!isNew && <Button type="button" color="red" variant="subtle" leftSection={<Trash2 size={14} />} disabled={remove.isPending} onClick={() => remove.mutate()}>Remove</Button>}</div>
      {apply.error !== null && <ErrorDetail error={normalizeError(apply.error)} />}
      {remove.error !== null && <ErrorDetail error={normalizeError(remove.error)} />}
      {apply.isSuccess && <p className="settings-note">Saved. Select this profile when creating a new Agent.</p>}
    </article>
  )
}

function parseProfiles(content: string): readonly ParsedAgentProfile[] {
  const errors: ParseError[] = []
  const parsed: unknown = parseJsonc(content, errors, { allowTrailingComma: true })
  if (!isRecord(parsed) || !isRecord(parsed.agentProfiles)) return []
  return Object.entries(parsed.agentProfiles).flatMap(([id, value]) => {
    if (!isRecord(value)) return []
    const routing = isRecord(value.providerRouting) ? value.providerRouting : {}
    const role = value.role === 'subagent' ? 'subagent' : 'agent'
    return [{
      id,
      raw: value,
      role,
      model: stringValue(value.model),
      effort: stringValue(value.modelReasoningEffort),
      policyPreset: typeof value.policyPreset === 'string' ? value.policyPreset : null,
      capabilities: Array.isArray(value.capabilities) ? value.capabilities.filter((item): item is string => typeof item === 'string') : [],
      contextStrategy: typeof value.contextStrategy === 'string' ? value.contextStrategy : null,
      retryMaxAttempts: typeof routing.retryMaxAttempts === 'number' ? routing.retryMaxAttempts : 1,
      fallback: Array.isArray(routing.fallback) ? routing.fallback.filter((item): item is string => typeof item === 'string') : []
    }]
  })
}

function parseRuntimeRoles(content: string): readonly ParsedRuntimeRole[] {
  const errors: ParseError[] = []
  const parsed: unknown = parseJsonc(content, errors, { allowTrailingComma: true })
  if (!isRecord(parsed) || !isRecord(parsed.roles)) return []
  return Object.entries(parsed.roles).flatMap(([roleName, value]) => {
    if (!isRecord(value) || !['agent', 'subagent', 'compactor', 'auto-review'].includes(roleName)) return []
    const routing = isRecord(value.providerRouting) ? value.providerRouting : {}
    return [{
      role: roleName as ParsedRuntimeRole['role'],
      model: stringValue(value.model),
      effort: stringValue(value.modelReasoningEffort),
      policyPreset: typeof value.policyPreset === 'string' ? value.policyPreset : null,
      capabilities: Array.isArray(value.capabilities) ? value.capabilities.filter((item): item is string => typeof item === 'string') : [],
      contextStrategy: typeof value.contextStrategy === 'string' ? value.contextStrategy : null,
      retryMaxAttempts: typeof routing.retryMaxAttempts === 'number' ? routing.retryMaxAttempts : 1,
      fallback: Array.isArray(routing.fallback) ? routing.fallback.filter((item): item is string => typeof item === 'string') : []
    }]
  })
}

async function writeConfigValue(client: LensApiClient, document: ConfigDocument, path: (string | number)[], value: unknown, removeKey?: string): Promise<ConfigDocument> {
  const content = document.content
  if (content === null) throw new Error('Config content is unavailable.')
  let nextContent = content
  if (removeKey !== undefined && removeKey !== path[path.length - 1]) nextContent = applyEdits(nextContent, modify(nextContent, [...path.slice(0, -1), removeKey], undefined, FORMATTING))
  nextContent = applyEdits(nextContent, modify(nextContent, path, value, FORMATTING))
  return validateAndWrite(client, document, nextContent)
}
async function removeConfigValue(client: LensApiClient, document: ConfigDocument, path: (string | number)[]): Promise<ConfigDocument> {
  const content = document.content
  if (content === null) throw new Error('Config content is unavailable.')
  return validateAndWrite(client, document, applyEdits(content, modify(content, path, undefined, FORMATTING)))
}
async function validateAndWrite(client: LensApiClient, document: ConfigDocument, nextContent: string): Promise<ConfigDocument> {
  const response = await client.request<ConfigDocument>({ route: requireRoute('CFG-03'), body: { content: nextContent, expected_file_digest: document.file_digest } })
  return response.data
}
function commaList(value: string): readonly string[] { return value.split(',').map((entry) => entry.trim()).filter((entry) => entry.length > 0) }
function isRecord(value: unknown): value is Record<string, unknown> { return typeof value === 'object' && value !== null && !Array.isArray(value) }
function stringValue(value: unknown): string { return typeof value === 'string' ? value : '' }
function inputError(message: string): LensApiError { return new LensApiError({ message, code: 'CLIENT_INPUT_INVALID' }) }
function requireRoute(id: string): RouteDefinition { const route = ROUTE_BY_ID.get(id); if (route === undefined) throw new Error(`Missing ${id} Route catalog entry.`); return route }
function normalizeError(error: unknown): LensApiError { return error instanceof LensApiError ? error : new LensApiError({ message: error instanceof Error ? error.message : 'The operation failed.' }) }
