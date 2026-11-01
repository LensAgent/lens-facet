import { LensApiError, ROUTE_BY_ID, type LensApiClient, type RouteDefinition } from '@lens/api-client'
import type { ConfigDocument, ConfigOptions } from '@lens/contracts-types'
import { Button, Input, NativeSelect } from '@mantine/core'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { applyEdits, modify, parse as parseJsonc, type ParseError } from 'jsonc-parser'
import { Save } from 'lucide-react'
import { useEffect, useState } from 'react'
import { EmptyState, LoadingState } from './presentation.js'
import { ErrorDetail } from './RouteRunner.js'
import { ConfigWarnings } from './config-diagnostics.js'
import { PromptSettings } from './SettingsPrompts.js'
import { SettingsIdleCompaction } from './SettingsIdleCompaction.js'

const CONFIG_QUERY_KEY = ['lens-settings', 'config']
const CONFIG_OPTIONS_QUERY_KEY = ['lens-settings', 'config-options']
const FORMATTING = { formattingOptions: { insertSpaces: true, tabSize: 2, eol: '\n' } } as const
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
  const document = configQuery.data?.data
  const roles = document?.content_omitted || document?.content === null || document === undefined
    ? []
    : parseRuntimeRoles(document.content)
  const options = optionsQuery.data?.data

  if (configQuery.isPending) return <LoadingState>Loading Runtime Roles…</LoadingState>
  if (configQuery.error) return <ErrorDetail error={normalizeError(configQuery.error)} />
  if (document === undefined || document.content_omitted || document.content === null) {
    return <div className="settings-section"><p className="settings-intro">The configuration file is too large to edit inline.</p></div>
  }

  return (
    <div className="settings-section settings-agents-page">
      <header className="settings-page-header">
        <div>
          <span className="settings-kicker">Agent behavior</span>
          <h2>Runtime Roles</h2>
          <p className="settings-intro">Defaults for new Root Agents, Subagents, compaction and policy auto-review. Existing Agents keep their persisted model and policy selections.</p>
        </div>
      </header>
      <ConfigWarnings document={document} />
      <section className="settings-agent-defaults">
        <div className="settings-subheading-row"><div><span className="settings-kicker">Config roles</span><h3>Creation defaults</h3></div><span className="settings-note">Applied when a create request omits an optional model, effort or policy field.</span></div>
        {roles.map((role) => <RuntimeRoleEditor key={role.role} client={client} document={document} role={role} options={options} />)}
      </section>
      {options?.user_prompts_supported === true && <PromptSettings client={client} document={document} initialSupported={options.initial_prompt_defaults_supported === true} />}
      {options?.idle_compaction_supported === true && <SettingsIdleCompaction client={client} document={document} />}
      {roles.length === 0 && <EmptyState>No Runtime Roles are present in the active config.</EmptyState>}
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
  const selectedModel = options?.models?.find((entry) => entry.model_reference === model)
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
        <label><span>Model</span><NativeSelect value={model} onChange={(event) => { const next = event.target.value; setModel(next); const entry = options?.models?.find((candidate) => candidate.model_reference === next); if (entry !== undefined && !entry.allowed_reasoning_efforts.includes(effort)) setEffort(entry.default_reasoning_effort) }}><option value={model}>{model}</option>{(options?.models ?? []).filter((entry) => entry.model_reference !== model).map((entry) => <option key={entry.model_reference} value={entry.model_reference}>{entry.model_reference}</option>)}</NativeSelect></label>
        <label><span>Reasoning effort</span><NativeSelect value={effort} onChange={(event) => setEffort(event.target.value)} disabled={allowedEfforts.length === 0}>{effort.length > 0 && !allowedEfforts.includes(effort) && <option value={effort}>{effort} (current)</option>}{allowedEfforts.map((entry) => <option key={entry} value={entry}>{entry}</option>)}</NativeSelect></label>
        <label><span>Policy preset{lockedPolicy ? ' (v1 requires empty)' : ''}</span><NativeSelect value={lockedPolicy ? '' : policyPreset} disabled={lockedPolicy} onChange={(event) => setPolicyPreset(event.target.value)}><option value="">{lockedPolicy ? '(none)' : '(select a preset)'}</option>{(options?.policy_presets ?? []).map((entry) => <option key={entry.name} value={entry.name}>{entry.name}</option>)}</NativeSelect></label>
        <label><span>Provider retry max attempts</span><Input type="number" min={1} value={retryMaxAttempts} onChange={(event) => setRetryMaxAttempts(event.target.value)} /></label>
      </div>
      <label><span>Capabilities{lockedCapabilities ? ' (v1 requires empty)' : ''}</span><Input disabled={lockedCapabilities} value={lockedCapabilities ? '' : capabilities} placeholder="Comma-separated capability IDs" onChange={(event) => setCapabilities(event.target.value)} /></label>
      <label><span>Context strategy{lockedContext ? ' (v1 requires default)' : ''}</span><Input disabled={lockedContext} value={lockedContext ? 'default' : contextStrategy} placeholder="default" onChange={(event) => setContextStrategy(event.target.value)} /></label>
      <label><span>Fallback models</span><Input value={fallback} placeholder="provider/model, provider/backup-model" onChange={(event) => setFallback(event.target.value)} /></label>
      <div className="action-row"><Button type="button" leftSection={<Save size={15} />} disabled={apply.isPending} onClick={() => apply.mutate()}>{apply.isPending ? 'Saving…' : 'Save role'}</Button></div>
      {apply.error !== null && <ErrorDetail error={normalizeError(apply.error)} />}
      {apply.isSuccess && <p className="settings-note">Saved. New runtime objects use these defaults when the request omits an optional override.</p>}
    </article>
  )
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
