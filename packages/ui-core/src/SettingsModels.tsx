import { LensApiError, ROUTE_BY_ID, type LensApiClient, type RouteDefinition } from '@lens/api-client'
import type { ConfigDocument, ConfigOptions, ValidateConfigResponse } from '@lens/contracts-types'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { applyEdits, modify, parse as parseJsonc, type ParseError } from 'jsonc-parser'
import { useEffect, useState } from 'react'
import { ErrorDetail } from './RouteRunner.js'

const CONFIG_QUERY_KEY = ['lens-settings', 'config']
const CONFIG_OPTIONS_QUERY_KEY = ['lens-settings', 'config-options']

interface ParsedProvider {
  readonly providerId: string
  readonly adapter: string
  readonly envName: string
}

interface ParsedRole {
  readonly role: string
  readonly model: string
  readonly modelReasoningEffort: string
  readonly policyPreset: string | null
  readonly capabilities: readonly string[]
  readonly contextStrategy: string | null
  readonly retryMaxAttempts: number
  readonly fallback: readonly string[]
}

/**
 * Models tab (Phase 4). Implements the documented Read-Modify-Write flow for Config
 * (`CFG-01` → targeted edit → `CFG-02` → `CFG-03` with CAS), per
 * `docs/design/webui-chat-redesign-plan.md` §2.
 *
 * The mockup shows a literal "Enter your API key" text field. The real Config schema
 * (`apps/server/src/modules/config/schema.ts` in the `lens-core` backend) defines
 * `SecretReference` as `string | { env: string, optional?: boolean }` — as of
 * 2026-08-21 a literal secret string is schema-legal again (this was previously
 * `{ env, optional? }` only, `additionalProperties: false`, making a literal
 * structurally impossible; that is no longer true and this comment previously
 * overstated it). This UI still deliberately only exposes the *environment variable
 * name* form, not a literal-secret input — storing a real secret in a JSONC config
 * file on disk is a bad practice regardless of whether the schema currently permits
 * it, not something enforced by the schema itself.
 */
export function SettingsModels({ client }: { readonly client: LensApiClient }) {
  const configQuery = useQuery({
    queryKey: CONFIG_QUERY_KEY,
    queryFn: async ({ signal }) => client.request<ConfigDocument>({ route: requireRoute('CFG-01'), signal }),
    meta: { readRoute: '/api/v1/config' }
  })
  const configOptionsQuery = useQuery({
    queryKey: CONFIG_OPTIONS_QUERY_KEY,
    queryFn: async ({ signal }) => client.request<ConfigOptions>({ route: requireRoute('CORE-15'), signal }),
    meta: { readRoute: '/api/v1/config/options' }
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

  const providers = parseProviders(document.content)
  const roles = parseRoles(document.content)
  if (providers.length === 0 && roles.length === 0) {
    return <div className="empty-state">No providers or roles are configured in <code>config/lens.jsonc</code>.</div>
  }

  const modelOptions = configOptionsQuery.data?.data.models ?? []
  const policyPresetOptions = configOptionsQuery.data?.data.policy_presets ?? []

  return (
    <div className="settings-section">
      <p className="settings-intro">
        API keys are never stored in the config file directly — the schema only accepts{' '}
        <code>{'{ "env": "VAR_NAME" }'}</code>. Set the actual secret as a real environment
        variable on the machine running <code>lens-core</code>.
      </p>
      {providers.map((provider) => (
        <ProviderCard key={provider.providerId} client={client} document={document} provider={provider} />
      ))}

      {roles.length > 0 && (
        <>
          <p className="settings-intro">
            Model, reasoning effort, Policy preset and default Capability assignment are the
            per-Role <em>template</em> applied to newly created Agents — not any individual
            Agent (see the Agents tab in a session for already-created instances, which cannot
            be re-pointed at a different model or preset once created). Context strategy and
            Provider routing (retry/fallback) are also global per-Role settings.
          </p>
          {roles.map((role) => (
            <RoleCard
              key={role.role}
              client={client}
              document={document}
              role={role}
              modelOptions={modelOptions}
              policyPresetOptions={policyPresetOptions}
            />
          ))}
        </>
      )}
    </div>
  )
}

function ProviderCard({
  client,
  document,
  provider
}: {
  readonly client: LensApiClient
  readonly document: ConfigDocument
  readonly provider: ParsedProvider
}) {
  const queryClient = useQueryClient()
  const [envName, setEnvName] = useState(provider.envName)
  useEffect(() => setEnvName(provider.envName), [provider.envName])

  const apply = useMutation({
    mutationFn: async (): Promise<ConfigDocument> => {
      const content = document.content
      if (content === null) throw new Error('Config content is unavailable.')
      const edits = modify(
        content,
        ['providers', provider.providerId, 'options', 'apiKey'],
        { env: envName.trim() },
        { formattingOptions: { insertSpaces: true, tabSize: 2, eol: '\n' } }
      )
      const nextContent = applyEdits(content, edits)

      const validation = await client.request<ValidateConfigResponse>({
        route: requireRoute('CFG-02'),
        body: { content: nextContent }
      })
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
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: CONFIG_QUERY_KEY })
    }
  })

  const changed = envName.trim() !== provider.envName
  const invalid = envName.trim().length === 0

  return (
    <div className="settings-provider">
      <header>
        <strong>{provider.providerId}</strong>
        <code>{provider.adapter}</code>
      </header>
      <label>
        <span>Environment variable name</span>
        <input
          value={envName}
          placeholder="e.g. OPENAI_API_KEY"
          onChange={(event) => setEnvName(event.target.value)}
        />
      </label>
      <div className="action-row">
        <button
          type="button"
          className="button button--primary"
          disabled={!changed || invalid || apply.isPending}
          onClick={() => apply.mutate()}
        >
          {apply.isPending ? 'Applying…' : 'Apply'}
        </button>
      </div>
      {apply.error !== null && <ErrorDetail error={normalizeError(apply.error)} />}
      {apply.isSuccess && (
        <p className="settings-note">
          Saved.
          {apply.data.pending_restart.length > 0
            ? ` Some changes require a restart to take effect: ${apply.data.pending_restart.join(', ')}.`
            : ' Applied without a restart.'}
        </p>
      )}
    </div>
  )
}

function RoleCard({
  client,
  document,
  role,
  modelOptions,
  policyPresetOptions
}: {
  readonly client: LensApiClient
  readonly document: ConfigDocument
  readonly role: ParsedRole
  readonly modelOptions: ConfigOptions['models']
  readonly policyPresetOptions: ConfigOptions['policy_presets']
}) {
  const queryClient = useQueryClient()
  const [model, setModel] = useState(role.model)
  const [modelReasoningEffort, setModelReasoningEffort] = useState(role.modelReasoningEffort)
  const [policyPreset, setPolicyPreset] = useState(role.policyPreset ?? '')
  const [capabilities, setCapabilities] = useState(role.capabilities.join(', '))
  const [contextStrategy, setContextStrategy] = useState(role.contextStrategy ?? '')
  const [retryMaxAttempts, setRetryMaxAttempts] = useState(String(role.retryMaxAttempts))
  const [fallback, setFallback] = useState(role.fallback.join(', '))
  useEffect(() => {
    setModel(role.model)
    setModelReasoningEffort(role.modelReasoningEffort)
    setPolicyPreset(role.policyPreset ?? '')
    setCapabilities(role.capabilities.join(', '))
    setContextStrategy(role.contextStrategy ?? '')
    setRetryMaxAttempts(String(role.retryMaxAttempts))
    setFallback(role.fallback.join(', '))
  }, [role])

  // `config/runtime.ts` validation rules (verified against real backend, 2026-08-18):
  // - `compactor`: policyPreset must be null, capabilities must be [].
  // - `auto-review`: policyPreset/capabilities must be empty, contextStrategy must be null.
  // - `agent`/`subagent`: policyPreset must reference an existing preset (non-null).
  const contextStrategyLocked = role.role === 'agent' || role.role === 'subagent' || role.role === 'compactor'
  const policyPresetLocked = role.role === 'compactor' || role.role === 'auto-review'
  const capabilitiesLocked = role.role === 'compactor' || role.role === 'auto-review'
  const policyPresetRequired = role.role === 'agent' || role.role === 'subagent'

  const selectedModel = modelOptions.find((entry) => entry.model_reference === model)
  const allowedEfforts = selectedModel?.allowed_reasoning_efforts ?? []

  const apply = useMutation({
    mutationFn: async (): Promise<ConfigDocument> => {
      const content = document.content
      if (content === null) throw new Error('Config content is unavailable.')
      const parsedRetry = Number.parseInt(retryMaxAttempts, 10)
      if (!Number.isInteger(parsedRetry) || parsedRetry < 1) {
        throw new LensApiError({ message: 'Retry max attempts must be a positive integer.', code: 'CLIENT_INPUT_INVALID' })
      }
      if (model.trim().length === 0) {
        throw new LensApiError({ message: 'A model reference is required.', code: 'CLIENT_INPUT_INVALID' })
      }
      const fallbackList = fallback.split(',').map((entry) => entry.trim()).filter((entry) => entry.length > 0)
      const capabilityList = capabilitiesLocked
        ? []
        : capabilities.split(',').map((entry) => entry.trim()).filter((entry) => entry.length > 0)
      const strategyValue = contextStrategy.trim().length === 0 ? null : contextStrategy.trim()
      const policyPresetValue = policyPresetLocked || policyPreset.trim().length === 0 ? null : policyPreset.trim()

      const formatting = { formattingOptions: { insertSpaces: true, tabSize: 2, eol: '\n' } }
      let nextContent = content
      nextContent = applyEdits(nextContent, modify(nextContent, ['roles', role.role, 'model'], model.trim(), formatting))
      nextContent = applyEdits(nextContent, modify(nextContent, ['roles', role.role, 'modelReasoningEffort'], modelReasoningEffort.trim(), formatting))
      nextContent = applyEdits(nextContent, modify(nextContent, ['roles', role.role, 'policyPreset'], policyPresetValue, formatting))
      nextContent = applyEdits(nextContent, modify(nextContent, ['roles', role.role, 'capabilities'], capabilityList, formatting))
      nextContent = applyEdits(nextContent, modify(nextContent, ['roles', role.role, 'contextStrategy'], strategyValue, formatting))
      nextContent = applyEdits(nextContent, modify(nextContent, ['roles', role.role, 'providerRouting'], {
        retryMaxAttempts: parsedRetry,
        fallback: fallbackList
      }, formatting))

      const validation = await client.request<ValidateConfigResponse>({
        route: requireRoute('CFG-02'),
        body: { content: nextContent }
      })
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
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: CONFIG_QUERY_KEY })
      void queryClient.invalidateQueries({ queryKey: CONFIG_OPTIONS_QUERY_KEY })
    }
  })

  const changed = model !== role.model
    || modelReasoningEffort !== role.modelReasoningEffort
    || policyPreset !== (role.policyPreset ?? '')
    || capabilities !== role.capabilities.join(', ')
    || contextStrategy !== (role.contextStrategy ?? '')
    || retryMaxAttempts !== String(role.retryMaxAttempts)
    || fallback !== role.fallback.join(', ')

  return (
    <div className="settings-provider">
      <header>
        <strong>{role.role}</strong>
      </header>
      <label>
        <span>Model</span>
        <select
          value={model}
          onChange={(event) => {
            const nextModel = event.target.value
            setModel(nextModel)
            const next = modelOptions.find((entry) => entry.model_reference === nextModel)
            if (next !== undefined && !next.allowed_reasoning_efforts.includes(modelReasoningEffort)) {
              setModelReasoningEffort(next.default_reasoning_effort)
            }
          }}
        >
          {model.length > 0 && !modelOptions.some((entry) => entry.model_reference === model) && (
            <option value={model}>{model} (not in current catalog)</option>
          )}
          {modelOptions.map((entry) => (
            <option key={entry.model_reference} value={entry.model_reference}>{entry.model_reference}</option>
          ))}
        </select>
      </label>
      <label>
        <span>Reasoning effort</span>
        <select
          value={modelReasoningEffort}
          disabled={allowedEfforts.length === 0}
          onChange={(event) => setModelReasoningEffort(event.target.value)}
        >
          {modelReasoningEffort.length > 0 && !allowedEfforts.includes(modelReasoningEffort) && (
            <option value={modelReasoningEffort}>{modelReasoningEffort} (not allowed for this model)</option>
          )}
          {allowedEfforts.map((effort) => (
            <option key={effort} value={effort}>{effort}</option>
          ))}
        </select>
      </label>
      <label>
        <span>
          Policy preset
          {policyPresetLocked
            ? ` (v1 requires empty for ${role.role})`
            : policyPresetRequired ? ' (required)' : ''}
        </span>
        <select
          value={policyPresetLocked ? '' : policyPreset}
          disabled={policyPresetLocked}
          onChange={(event) => setPolicyPreset(event.target.value)}
        >
          <option value="">{policyPresetLocked ? '(none)' : '(select a preset)'}</option>
          {policyPresetOptions.map((preset) => (
            <option key={preset.name} value={preset.name}>{preset.name}</option>
          ))}
        </select>
      </label>
      <label>
        <span>
          Default capabilities (comma-separated capability IDs)
          {capabilitiesLocked ? ` (v1 requires empty for ${role.role})` : ''}
        </span>
        <input
          value={capabilitiesLocked ? '' : capabilities}
          disabled={capabilitiesLocked}
          placeholder="Only capabilities registered with assignment mode 'configured' are accepted"
          onChange={(event) => setCapabilities(event.target.value)}
        />
        {!capabilitiesLocked && (
          <p className="settings-note">
            The Config schema only accepts a Capability ID here if its registration sets{' '}
            <code>defaultAssignment: &quot;configured&quot;</code> (`registry.ts`{' '}
            <code>role_capability_assignment_mode</code>). Verified against the real backend
            (2026-08-21, 20-capability catalog): <code>terminal_command_run</code> and{' '}
            <code>lsp_request</code> currently use that mode; most others are either always
            assigned (<code>all_new_agents</code>) or never assignable through Role config at all
            (<code>none</code>). This is a live backend fact, not a fixed list — check the Tools
            tab's Capability catalog for the current set.
          </p>
        )}
      </label>
      <label>
        <span>Context strategy{contextStrategyLocked ? ' (v1 requires "default" for this Role)' : ' (empty = null)'}</span>
        <input
          value={contextStrategy}
          placeholder="default"
          disabled={contextStrategyLocked}
          onChange={(event) => setContextStrategy(event.target.value)}
        />
      </label>
      <label>
        <span>Provider retry max attempts</span>
        <input
          type="number"
          min={1}
          value={retryMaxAttempts}
          onChange={(event) => setRetryMaxAttempts(event.target.value)}
        />
      </label>
      <label>
        <span>Fallback models (comma-separated provider/model)</span>
        <input
          value={fallback}
          placeholder="e.g. anthropic/claude-sonnet, openai/gpt-4o"
          onChange={(event) => setFallback(event.target.value)}
        />
      </label>
      <div className="action-row">
        <button
          type="button"
          className="button button--primary"
          disabled={!changed || apply.isPending}
          onClick={() => apply.mutate()}
        >
          {apply.isPending ? 'Applying…' : 'Apply'}
        </button>
      </div>
      {apply.error !== null && <ErrorDetail error={normalizeError(apply.error)} />}
      {apply.isSuccess && (
        <p className="settings-note">
          Saved.
          {apply.data.pending_restart.length > 0
            ? ` Some changes require a restart to take effect: ${apply.data.pending_restart.join(', ')}.`
            : ' Applied without a restart.'}
        </p>
      )}
    </div>
  )
}

function parseProviders(content: string): readonly ParsedProvider[] {
  const errors: ParseError[] = []
  const parsed: unknown = parseJsonc(content, errors, { allowTrailingComma: true })
  if (typeof parsed !== 'object' || parsed === null) return []
  const providers = (parsed as Record<string, unknown>).providers
  if (typeof providers !== 'object' || providers === null) return []
  return Object.entries(providers as Record<string, unknown>).map(([providerId, value]) => {
    const record = (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>
    const adapter = typeof record.adapter === 'string' ? record.adapter : 'unknown adapter'
    const options = (typeof record.options === 'object' && record.options !== null ? record.options : {}) as Record<string, unknown>
    const apiKey = (typeof options.apiKey === 'object' && options.apiKey !== null ? options.apiKey : {}) as Record<string, unknown>
    const envName = typeof apiKey.env === 'string' ? apiKey.env : ''
    return { providerId, adapter, envName }
  })
}

function parseRoles(content: string): readonly ParsedRole[] {
  const errors: ParseError[] = []
  const parsed: unknown = parseJsonc(content, errors, { allowTrailingComma: true })
  if (typeof parsed !== 'object' || parsed === null) return []
  const roles = (parsed as Record<string, unknown>).roles
  if (typeof roles !== 'object' || roles === null) return []
  return Object.entries(roles as Record<string, unknown>).map(([role, value]) => {
    const record = (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>
    const model = typeof record.model === 'string' ? record.model : ''
    const modelReasoningEffort = typeof record.modelReasoningEffort === 'string' ? record.modelReasoningEffort : ''
    const policyPreset = typeof record.policyPreset === 'string' ? record.policyPreset : null
    const capabilities = Array.isArray(record.capabilities)
      ? record.capabilities.filter((entry): entry is string => typeof entry === 'string')
      : []
    const contextStrategy = typeof record.contextStrategy === 'string' ? record.contextStrategy : null
    const routing = (typeof record.providerRouting === 'object' && record.providerRouting !== null ? record.providerRouting : {}) as Record<string, unknown>
    const retryMaxAttempts = typeof routing.retryMaxAttempts === 'number' ? routing.retryMaxAttempts : 1
    const fallback = Array.isArray(routing.fallback) ? routing.fallback.filter((entry): entry is string => typeof entry === 'string') : []
    return { role, model, modelReasoningEffort, policyPreset, capabilities, contextStrategy, retryMaxAttempts, fallback }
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
