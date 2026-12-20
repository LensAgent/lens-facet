import { saveConfig, type ConfigEdit } from './save-config.js'
import { CONFIG_QUERY_KEY, CONFIG_OPTIONS_QUERY_KEY, useConfigDocument, useConfigOptions } from './config-queries.js'
import { inputError, normalizeError } from './operation-errors.js'
import type { LensApiClient } from '@lens/api-client'
import { queryKeys } from '@lens/domain'
import type { CommunityModelCatalog, ConfigDocument, ConfigOptions } from '@lens/contracts-types'
import { Badge, Button, Input, NativeSelect, TextInput } from '@mantine/core'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { parse as parseJsonc, type ParseError } from 'jsonc-parser'
import { Plus, RefreshCw, Save, Server, Trash2 } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { EmptyState, LoadingState } from './presentation.js'
import { DEFAULT_CREDENTIAL_SOURCE, providerCredential, type CredentialSource } from './provider-credential.js'
import { ResizableSplit } from './ResizableSplit.js'
import { ErrorDetail } from './RouteRunner.js'
import { ConfigApplyStatus, ConfigWarnings, ModelBudgetFacts } from './config-diagnostics.js'
import { WebSearchFacts } from './SettingsWeb.js'
import { ProviderModelDiscovery } from './ProviderModelDiscovery.js'
import { CommunityModelDiscovery, useCommunityModelCatalog } from './CommunityModelDiscovery.js'
import { usePreferences } from './local-preferences.js'
import { message, useMessages } from './messages.js'

const ID_PATTERN = /^[a-z0-9][a-z0-9._-]{0,127}$/u

interface ParsedModel {
  readonly modelId: string
  readonly raw: Record<string, unknown>
  readonly contextWindowTokens: number | null
  readonly maxOutputTokens: number | null
  readonly harnessProfile: string | null
  readonly usageReliable: boolean | null
  readonly cacheSupported: boolean | null
}

interface ParsedProvider {
  readonly providerId: string
  readonly raw: Record<string, unknown>
  readonly adapter: string
  readonly options: Record<string, unknown>
  /** The environment variable the key is read from, when that is how it is configured. */
  readonly envName: string
  /**
   * Whether the Server holds the key itself rather than a reference to a variable. Its value is never sent
   * here -- `options.apiKey` arrives as the placeholder -- so this is all the form can know about it.
   */
  readonly storesKey: boolean
  readonly models: readonly ParsedModel[]
}

interface CatalogProvenance {
  readonly source: 'models.dev'
  readonly sourceProviderId: string
  readonly modelId: string
  readonly fetchedAt: string
  readonly contentDigest: string
  readonly sourceUpdatedAt: string | null
  readonly contextWindowTokens: number
}

export function SettingsModels({ client, initialProviderId = null }: { readonly client: LensApiClient; readonly initialProviderId?: string | null }) {
  const t = useMessages()
  const configQuery = useConfigDocument(client)
  const configOptionsQuery = useConfigOptions(client)
  const [selectedProviderId, setSelectedProviderId] = useState<string | null>(initialProviderId)
  const [addingProvider, setAddingProvider] = useState(false)
  const document = configQuery.data?.data
  const content = document?.content
  const providers = useMemo(() => content === null || content === undefined
    ? []
    : parseProviders(content), [content])
  const selectedId = providers.some((item) => item.providerId === selectedProviderId)
    ? selectedProviderId
    : providers[0]?.providerId ?? null
  const selectedProvider = providers.find((item) => item.providerId === selectedId) ?? null
  const options = configOptionsQuery.data?.data

  useEffect(() => {
    if (selectedId !== null && selectedId !== selectedProviderId) setSelectedProviderId(selectedId)
  }, [selectedId, selectedProviderId])

  if (configQuery.isPending) return <LoadingState>Loading configuration…</LoadingState>
  if (configQuery.error) return <ErrorDetail error={normalizeError(configQuery.error)} />

  if (document === undefined || document.content_omitted || document.content === null) {
    return <div className="settings-section"><p className="settings-intro">The configuration file is too large to edit inline.</p></div>
  }

  return (
    <div className="settings-section settings-models-page">
      <header className="settings-page-header">
        <div>
          <span className="settings-kicker">Runtime registry</span>
          <h2>Models</h2>
          <p className="settings-intro">Manage providers and keep each provider&apos;s model catalog, context budget, and harness behavior together.</p>
        </div>
        <Button type="button" leftSection={<Plus size={15} />} onClick={() => setAddingProvider((value) => !value)}>Add provider</Button>
      </header>

      <ConfigWarnings document={document} />
      <ConfigApplyStatus document={document} />
      <p className="settings-note">Fields below edit the configuration file. Runtime facts show the values currently reported by Core. Saving validates configuration without contacting the provider; send a message separately to verify a model response.</p>
      {configOptionsQuery.error !== null && <ErrorDetail error={normalizeError(configOptionsQuery.error)} />}

      {addingProvider && (
        <ProviderEditor client={client} document={document} supportsGoogle={options?.google_model_adapter_supported === true} onSaved={(providerId) => {
          setAddingProvider(false)
          setSelectedProviderId(providerId)
        }} />
      )}

      {providers.length === 0 && !addingProvider ? (
        <EmptyState>No providers are configured. Add one to create a model catalog.</EmptyState>
      ) : (
        <ResizableSplit className="settings-model-layout" initialSize={224} minSize={176} maxSize={360} storageKey="settings-model-providers-v2">
          <aside className="settings-provider-list" aria-label="Providers">
            <div className="settings-subheading-row"><h3>Providers</h3><Badge variant="light">{providers.length}</Badge></div>
            {providers.map((provider) => (
              <button
                className={provider.providerId === selectedId ? 'settings-provider-link is-active' : 'settings-provider-link'}
                key={provider.providerId}
                type="button"
                onClick={() => { setAddingProvider(false); setSelectedProviderId(provider.providerId) }}
              >
                <span><Server size={15} /><strong>{provider.providerId}</strong></span>
                <small>{message(provider.models.length === 1 ? t.oneModel : t.modelCount, { count: String(provider.models.length) })}</small>
              </button>
            ))}
          </aside>
          {selectedProvider !== null && (
            <section className="settings-model-project">
              <ProviderEditor client={client} document={document} provider={selectedProvider} supportsGoogle={options?.google_model_adapter_supported === true}
                credentialStatus={options?.models.find(model => model.model_reference.startsWith(`${selectedProvider.providerId}/`))?.credential_status}
                onSaved={() => undefined} />
              <ModelCatalog key={selectedProvider.providerId} client={client} document={document} provider={selectedProvider} options={options} />
            </section>
          )}
        </ResizableSplit>
      )}
    </div>
  )
}

function ProviderEditor({
  client,
  document,
  provider,
  credentialStatus,
  supportsGoogle,
  onSaved
}: {
  readonly client: LensApiClient
  readonly document: ConfigDocument
  readonly provider?: ParsedProvider
  readonly credentialStatus?: ConfigOptions['models'][number]['credential_status']
  readonly supportsGoogle: boolean
  readonly onSaved: (providerId: string) => void
}) {
  const t = useMessages()
  const queryClient = useQueryClient()
  const isNew = provider === undefined
  const [providerId, setProviderId] = useState(provider?.providerId ?? '')
  const [adapter, setAdapter] = useState(provider?.adapter ?? '@ai-sdk/openai-compatible')
  const [envName, setEnvName] = useState(provider?.envName ?? '')
  const initialSource = provider?.envName ? 'env' : DEFAULT_CREDENTIAL_SOURCE
  const [credentialSource, setCredentialSource] = useState<CredentialSource>(initialSource)
  const [apiKey, setApiKey] = useState('')
  const [baseUrl, setBaseUrl] = useState(stringValue(provider?.options.baseURL))
  const [reasoningEfforts, setReasoningEfforts] = useState(effortsText(provider?.raw.reasoningEfforts) || 'none, low, medium, high')
  useEffect(() => {
    setProviderId(provider?.providerId ?? '')
    setAdapter(provider?.adapter ?? '@ai-sdk/openai-compatible')
    setEnvName(provider?.envName ?? '')
    setCredentialSource(initialSource)
    // Never carried across Providers, and never seeded from one: the field is empty because the Server does
    // not send the key back, and an empty field already means "leave the credential alone".
    setApiKey('')
    setBaseUrl(stringValue(provider?.options.baseURL))
    setReasoningEfforts(effortsText(provider?.raw.reasoningEfforts) || 'none, low, medium, high')
  }, [provider, initialSource])

  const apply = useMutation({
    mutationFn: async () => {
      const id = providerId.trim()
      if (!ID_PATTERN.test(id)) throw inputError('Provider ID must use lowercase letters, digits, dot, underscore, or hyphen.')
      const credential = providerCredential({
        source: credentialSource,
        key: apiKey,
        envName,
        storesKey: provider?.storesKey ?? false,
        ...(provider === undefined ? {} : { currentEnvName: provider.envName })
      })
      if (!credential.ok) throw inputError(credential.message)
      if (isNew && parseProviders(document.content ?? '').some((item) => item.providerId === id)) throw inputError(`Provider "${id}" already exists.`)
      const current = provider?.raw ?? {}
      // Spread first so settings this form does not show -- `options.headers` -- survive the save. They
      // arrive redacted and are written back as the placeholder, which the Server resolves against the file.
      const options = { ...provider?.options } as Record<string, unknown>
      // Only written when it actually changed. Assigning the value read back would drop any part of it this
      // form does not model, such as an environment reference's `optional`.
      if (!credential.keep) options.apiKey = credential.apiKey
      if (baseUrl.trim().length > 0) options.baseURL = baseUrl.trim()
      else delete options.baseURL
      const value = { ...current, adapter, options, models: provider === undefined ? {} : current.models }
      setReasoningEffortsValue(value, reasoningEfforts)
      return writeConfigValue(client, document, ['providers', id], value, provider?.providerId, provider?.raw)
    },
    onSuccess: () => {
      setApiKey('')
      void queryClient.invalidateQueries({ queryKey: CONFIG_QUERY_KEY })
      void queryClient.invalidateQueries({ queryKey: CONFIG_OPTIONS_QUERY_KEY })
      void queryClient.invalidateQueries({ queryKey: queryKeys.route(client.scopeKey, 'CORE-15', {}, {}) })
      onSaved(providerId.trim())
    }
  })

  return (
    <div className={isNew ? 'settings-provider settings-provider--new' : 'settings-provider settings-provider--editor'}>
      <header>
        <div><span className="settings-kicker">{isNew ? 'New connection' : 'Provider'}</span><strong>{isNew ? 'Add provider' : provider?.providerId}</strong></div>
        {provider && <code>{message(provider.models.length === 1 ? t.oneModel : t.modelCount, { count: String(provider.models.length) })}</code>}
      </header>
      <div className="settings-form-grid">
        <label><span>Provider ID</span><Input disabled={!isNew} value={providerId} placeholder="e.g. openai" onChange={(event) => setProviderId(event.target.value)} /></label>
        <label><span>Adapter</span><NativeSelect value={adapter} onChange={(event) => setAdapter(event.target.value)}><option value="@ai-sdk/openai">@ai-sdk/openai</option><option value="@ai-sdk/openai-compatible">@ai-sdk/openai-compatible</option><option value="@ai-sdk/anthropic">@ai-sdk/anthropic</option>{(supportsGoogle || provider?.adapter === '@ai-sdk/google') && <option value="@ai-sdk/google">@ai-sdk/google</option>}</NativeSelect></label>
        <label>
          <span>{t.credentialSource}</span>
          <NativeSelect aria-label={t.credentialSource} value={credentialSource} onChange={(event) => setCredentialSource(event.target.value as CredentialSource)}>
            <option value="key">{t.credentialLiteral}</option>
            <option value="env">{t.credentialVariable}</option>
          </NativeSelect>
          <small>{credentialSource === 'key'
            ? 'Stored in the server config file as plaintext. Protect access to this file. Saving applies to the next model call without a restart.'
            : 'The key stays out of the config file. Set the variable in the server\'s environment, then restart it.'}</small>
        </label>
        {credentialSource === 'key' ? (
          <label>
            <span>API key</span>
            <Input
              autoComplete="off"
              onChange={(event) => setApiKey(event.target.value)}
              placeholder={provider?.storesKey === true
                ? '•••••••••••• (stored)'
                : 'sk-…'}
              type="password"
              value={apiKey}
            />
            <small>{provider?.storesKey === true
              ? 'Held by the server and never returned to this page. Type a new key to replace it; leave blank to keep it.'
              : provider?.envName
                ? `Leave blank to keep the configured variable ${provider.envName}.`
                : 'Held by the server and shown as •••• afterwards. It is never returned to this page.'}</small>
          </label>
        ) : (
          <label>
            <span>API key environment variable</span>
            <Input value={envName} placeholder="OPENAI_API_KEY" onChange={(event) => setEnvName(event.target.value)} />
            <small>The variable name the server reads the key from, not the key.</small>
          </label>
        )}
        <label><span>Base URL <small>(optional)</small></span><Input aria-label="Base URL" value={baseUrl} placeholder="https://api.example.com/v1" onChange={(event) => setBaseUrl(event.target.value)} /><small>Use the full base path required by your endpoint. Saving keeps that path, including any /v1 suffix.</small></label>
        <label><span>Provider reasoning efforts</span><Input value={reasoningEfforts} placeholder="e.g. none, low, medium, high" onChange={(event) => setReasoningEfforts(event.target.value)} /><small>Comma-separated values supported by this Provider. Models inherit these unless overridden.</small></label>
        {adapter === '@ai-sdk/google' && <p className="settings-note">{t.googleReasoningLevels}</p>}
      </div>
      {credentialStatus && <p role="status" className={credentialStatus === 'missing' ? 'run-error' : 'settings-note'}>
        {credentialStatus === 'missing' ? provider?.envName ? t.credentialRestart : t.credentialMissing
          : credentialStatus === 'present' ? t.credentialPresent : t.credentialOptional}
      </p>}
      <div className="action-row"><Button type="button" leftSection={<Save size={15} />} disabled={apply.isPending} onClick={() => apply.mutate()}>{apply.isPending ? 'Saving…' : isNew ? 'Add provider' : 'Save provider'}</Button></div>
      {apply.error !== null && <ErrorDetail error={normalizeError(apply.error)} />}
      {apply.isSuccess && credentialStatus !== 'missing' && <p className="settings-note">Saved. {apply.data.data.pending_restart.length > 0
        ? 'A restart is required for this change.'
        : 'Changes are active.'}</p>}
    </div>
  )
}

function ModelCatalog({ client, document, provider, options }: { readonly client: LensApiClient; readonly document: ConfigDocument; readonly provider: ParsedProvider; readonly options: ConfigOptions | undefined }) {
  const [adding, setAdding] = useState(false)
  const [candidateModelId, setCandidateModelId] = useState('')
  const [refreshing, setRefreshing] = useState(false)
  const queryClient = useQueryClient()
  const communityEnabled = options?.community_model_catalog_supported === true
  const communityQuery = useCommunityModelCatalog(client, provider.providerId, communityEnabled)
  const community = communityEnabled ? communityQuery.data?.data : undefined
  const refresh = async (): Promise<void> => {
    setRefreshing(true)
    await queryClient.invalidateQueries({ queryKey: CONFIG_QUERY_KEY })
    await queryClient.invalidateQueries({ queryKey: CONFIG_OPTIONS_QUERY_KEY })
    setRefreshing(false)
  }
  return (
    <div className="settings-model-catalog">
      <header className="settings-subheading-row">
        <div><span className="settings-kicker">Provider catalog</span><h3>{provider.providerId} models</h3></div>
        <div className="action-row"><Button type="button" variant="subtle" leftSection={<RefreshCw size={14} />} loading={refreshing} onClick={() => void refresh()}>Refresh</Button><Button type="button" leftSection={<Plus size={15} />} onClick={() => { setCandidateModelId(''); setAdding((value) => !value) }}>Add model</Button></div>
      </header>
      {options?.provider_model_catalog_supported === true && ['@ai-sdk/openai', '@ai-sdk/openai-compatible'].includes(provider.adapter) &&
        <ProviderModelDiscovery key={provider.providerId} client={client} providerId={provider.providerId}
          configuredIds={provider.models.map(model => model.modelId)} onSelect={id => { setCandidateModelId(id); setAdding(true) }} />}
      {communityEnabled && <CommunityModelDiscovery client={client} providerId={provider.providerId} catalog={communityQuery}
        configuredIds={provider.models.map(model => model.modelId)} onSelect={id => { setCandidateModelId(id); setAdding(true) }} />}
      {adding && <ModelEditor key={`${provider.providerId}:${candidateModelId}`} client={client} document={document} provider={provider} options={options}
        community={community} initialModelId={candidateModelId} onSaved={() => { setAdding(false); setCandidateModelId('') }} />}
      {provider.models.length === 0 && !adding ? <EmptyState>No models are configured for this provider.</EmptyState> : provider.models.map((model) => <ModelEditor key={model.modelId} client={client} document={document} provider={provider} model={model} options={options} community={community} onSaved={() => undefined} />)}
    </div>
  )
}

function ModelEditor({ client, document, provider, model, options, community, onSaved, initialModelId = '' }: { readonly client: LensApiClient; readonly document: ConfigDocument; readonly provider: ParsedProvider; readonly model?: ParsedModel; readonly options: ConfigOptions | undefined; readonly community: CommunityModelCatalog | undefined; readonly onSaved: () => void; readonly initialModelId?: string }) {
  const queryClient = useQueryClient()
  const t = useMessages()
  const { language } = usePreferences()
  const locale = language === 'zh-CN' ? 'zh-CN' : 'en'
  const isNew = model === undefined
  const [modelId, setModelId] = useState(model?.modelId ?? initialModelId)
  const [contextWindowTokens, setContextWindowTokens] = useState(model?.contextWindowTokens === null || model === undefined ? '' : String(model.contextWindowTokens))
  const [contextTouched, setContextTouched] = useState(false)
  const [maxOutputTokens, setMaxOutputTokens] = useState(String(model?.maxOutputTokens ?? ''))
  const [outputTouched, setOutputTouched] = useState(false)
  const [selectedCatalog, setSelectedCatalog] = useState<CatalogProvenance | null>(null)
  const [harnessProfile, setHarnessProfile] = useState(model?.harnessProfile ?? '')
  const [serviceTier, setServiceTier] = useState(stringValue(model?.raw.serviceTier))
  const supportsTiers = provider.adapter === '@ai-sdk/openai' && options?.openai_service_tier_supported === true
  const [usageReliable, setUsageReliable] = useState(booleanChoice(model?.usageReliable))
  const [cacheSupported, setCacheSupported] = useState(booleanChoice(model?.cacheSupported))
  const [nativeWebSearch, setNativeWebSearch] = useState(booleanChoice(booleanOrNull(model?.raw.nativeWebSearch)))
  const [reasoningEfforts, setReasoningEfforts] = useState(effortsText(model?.raw.reasoningEfforts) || (effortsText(provider.raw.reasoningEfforts).length > 0 || initialModelId.length > 0 ? '' : 'none, low, medium, high'))
  useEffect(() => {
    setModelId(model?.modelId ?? initialModelId)
    setContextWindowTokens(model?.contextWindowTokens === null || model === undefined ? '' : String(model.contextWindowTokens))
    setContextTouched(false)
    setMaxOutputTokens(String(model?.maxOutputTokens ?? ''))
    setOutputTouched(false)
    setSelectedCatalog(null)
    setHarnessProfile(model?.harnessProfile ?? '')
    setServiceTier(stringValue(model?.raw.serviceTier))
    setUsageReliable(booleanChoice(model?.usageReliable))
    setCacheSupported(booleanChoice(model?.cacheSupported))
    setNativeWebSearch(booleanChoice(booleanOrNull(model?.raw.nativeWebSearch)))
    setReasoningEfforts(effortsText(model?.raw.reasoningEfforts) || (effortsText(provider.raw.reasoningEfforts).length > 0 || initialModelId.length > 0 ? '' : 'none, low, medium, high'))
  }, [initialModelId, model, provider.raw.reasoningEfforts])

  const reference = `${provider.providerId}/${modelId.trim()}`
  const modelOption = options?.models?.find((entry) => entry.model_reference === reference)
  const profileOptions = options?.model_profiles ?? []
  const match = community?.models.find(item => item.model_id === modelId.trim())
  const suggestion: CatalogProvenance | null = match === undefined || community?.source_provider_id == null
    || community.fetched_at === null || community.content_digest === null ? null : {
      source: 'models.dev', sourceProviderId: community.source_provider_id, modelId: match.model_id, fetchedAt: community.fetched_at,
      contentDigest: community.content_digest, sourceUpdatedAt: match.source_updated_at, contextWindowTokens: match.context_window_tokens
    }
  const recorded = isRecord(model?.raw.catalogMetadata) ? model.raw.catalogMetadata : null
  const contextError = contextWindowTokens.trim().length === 0 ? 'Context length is required.'
    : positiveNumber(contextWindowTokens) === null ? 'Context length must be a positive safe integer.' : null
  const outputLimit = positiveNumber(maxOutputTokens)
  const outputError = maxOutputTokens.trim() === '' ? 'Maximum output tokens is required.'
    : outputLimit === null ? 'Maximum output tokens must be a positive safe integer.' : null

  const apply = useMutation({
    mutationFn: async () => {
      const id = modelId.trim()
      if (id.length === 0 || /\s/u.test(id)) throw inputError('Model name must be non-empty and must not contain whitespace.')
      const context = positiveNumber(contextWindowTokens)
      if (context === null) throw inputError(contextError ?? 'Context length must be a positive safe integer.')
      if (outputLimit === null) throw inputError(outputError ?? 'Invalid output limit.')
      if (isNew && provider.models.some((entry) => entry.modelId === id)) throw inputError(`Model "${id}" already exists.`)
      const value: Record<string, unknown> = { ...(model?.raw ?? {}) }
      value.contextWindowTokens = context
      value.maxOutputTokens = outputLimit
      if (supportsTiers) {
        if (serviceTier) value.serviceTier = serviceTier
        else delete value.serviceTier
      }
      if (selectedCatalog !== null && selectedCatalog.modelId === id && selectedCatalog.contextWindowTokens === context) value.catalogMetadata = selectedCatalog
      if (harnessProfile.trim().length === 0) delete value.harnessProfile
      else value.harnessProfile = harnessProfile.trim()
      setOptionalBoolean(value, 'usageReliable', usageReliable)
      setOptionalBoolean(value, 'cacheSupported', cacheSupported)
      setOptionalBoolean(value, 'nativeWebSearch', nativeWebSearch)
      setReasoningEffortsValue(value, reasoningEfforts)
      return writeConfigValue(client, document, ['providers', provider.providerId, 'models', id], value, model?.modelId, model?.raw)
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: CONFIG_QUERY_KEY })
      void queryClient.invalidateQueries({ queryKey: CONFIG_OPTIONS_QUERY_KEY })
      onSaved()
    }
  })
  const remove = useMutation({
    mutationFn: () => saveConfig(client, document, [['providers', provider.providerId, 'models', model?.modelId ?? ''], undefined]),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: CONFIG_QUERY_KEY })
      void queryClient.invalidateQueries({ queryKey: CONFIG_OPTIONS_QUERY_KEY })
    }
  })

  return (
    <article className={isNew ? 'settings-provider settings-provider--new settings-model-editor' : 'settings-provider settings-model-editor'}>
      <header><div><span className="settings-kicker">{isNew ? 'New model' : 'Model'}</span><strong>{isNew ? 'Add model' : model?.modelId}</strong></div><code>{reference}</code></header>
      <div className="settings-form-grid settings-form-grid--model">
        {supportsTiers && <label><span>{t.serviceTier}</span>
          <NativeSelect aria-label={`${t.serviceTier} · ${reference}`} value={serviceTier} onChange={event => setServiceTier(event.target.value)}>
            <option value="">{t.projectTier}</option>
            <option value="auto">Auto</option>
            <option value="default">Standard</option>
            <option value="priority">Fast (priority)</option>
            <option value="flex">Flex</option>
          </NativeSelect>
          <small>{t.tierPrice}</small>
        </label>}
        <label><span>Model name</span><Input disabled={!isNew} value={modelId} placeholder="gpt-4o" onChange={(event) => { setModelId(event.target.value); setSelectedCatalog(null) }} /></label>
        <TextInput label="Context length" aria-label="Context length" type="number" required min={1} max={Number.MAX_SAFE_INTEGER} step={1} value={contextWindowTokens} placeholder="400000" error={contextTouched ? contextError : null} errorProps={{ role: 'alert' }} onBlur={() => setContextTouched(true)} onChange={(event) => { setContextWindowTokens(event.target.value); setSelectedCatalog(null) }} />
        <TextInput label="Maximum output tokens" aria-label="Maximum output tokens" type="number" required min={1} max={Number.MAX_SAFE_INTEGER} step={1} value={maxOutputTokens} placeholder="8192" error={outputTouched ? outputError : null} errorProps={{ role: 'alert' }} onBlur={() => setOutputTouched(true)} onChange={event => setMaxOutputTokens(event.target.value)} />
        <label><span>Model reasoning efforts</span><Input value={reasoningEfforts} placeholder={effortsText(provider.raw.reasoningEfforts) || 'e.g. none, low, medium, high'} onChange={(event) => setReasoningEfforts(event.target.value)} /><small>Comma-separated upstream values. Leave blank to inherit Provider reasoningEfforts; at least one level must be configured.</small></label>
        <label><span>Harness profile</span><NativeSelect value={harnessProfile} onChange={(event) => setHarnessProfile(event.target.value)}><option value="">generic</option>{profileOptions.map((entry) => <option key={`${entry.id}:${entry.version}`} value={entry.id}>{entry.id} v{entry.version}</option>)}</NativeSelect></label>
        <label><span>Usage reporting</span><NativeSelect value={usageReliable} onChange={(event) => setUsageReliable(event.target.value as BooleanChoice)}><option value="default">Provider default</option><option value="true">Reliable</option><option value="false">Estimated</option></NativeSelect></label>
        <label><span>Prompt cache</span><NativeSelect value={cacheSupported} onChange={(event) => setCacheSupported(event.target.value as BooleanChoice)}><option value="default">Provider default</option><option value="true">Supported</option><option value="false">Unsupported</option></NativeSelect></label>
        <label><span>Native web search</span><NativeSelect aria-label={`Native web search for ${reference}`} value={nativeWebSearch} onChange={event => setNativeWebSearch(event.target.value as BooleanChoice)}><option value="default">Not declared</option><option value="true" disabled={provider.adapter !== '@ai-sdk/openai' && provider.adapter !== '@ai-sdk/anthropic'}>Supported by this endpoint and model</option><option value="false">Unsupported</option></NativeSelect><small>Enable only after verifying provider-native search support. This does not configure an independent search service.</small></label>
      </div>
      {recorded !== null && <p className="settings-note">{message(t.lastCatalogSuggestion, {
        source: String(recorded.source), provider: String(recorded.sourceProviderId), tokens: String(recorded.contextWindowTokens),
        state: model?.contextWindowTokens === recorded.contextWindowTokens ? t.catalogValueMatches : t.catalogManualOverride
      })}</p>}
      {suggestion !== null && <div className="action-row"><span>{message(t.communitySuggestion, {
        current: contextWindowTokens || t.unknownValue, suggested: suggestion.contextWindowTokens.toLocaleString(locale),
        provider: suggestion.sourceProviderId, time: new Date(suggestion.fetchedAt).toLocaleString(locale)
      })}</span>
        <Button type="button" size="compact-sm" variant="default" onClick={() => { setContextWindowTokens(String(suggestion.contextWindowTokens)); setSelectedCatalog(suggestion) }}>{t.useCatalogValue}</Button></div>}
      {Object.hasOwn(model?.raw ?? {}, 'programmaticToolCallingSupported') && <p className="settings-note">Legacy programmaticToolCallingSupported is preserved in the configuration file. It does not control local programmatic tool calling.</p>}
      <div className="settings-model-facts">
        <div><span>Runtime context length</span><strong>{modelOption?.context_window_tokens == null ? 'Not provided by Core' : `${modelOption.context_window_tokens.toLocaleString()} tokens`}</strong><small>Effective model configuration reported by Core.</small></div>
        <ModelBudgetFacts option={modelOption} />
        <WebSearchFacts value={modelOption?.web_search} />
        <div><span>Runtime reasoning efforts</span><strong>{(modelOption?.allowed_reasoning_efforts ?? []).join(' · ') || 'Not provided by Core'}</strong><small>File source: {Array.isArray(model?.raw.reasoningEfforts) ? 'model reasoningEfforts' : 'inherited provider reasoningEfforts'}. Runtime values may differ until changes are applied.</small></div>
      </div>
      <div className="action-row"><Button type="button" leftSection={<Save size={15} />} disabled={apply.isPending} onClick={() => { setContextTouched(true); setOutputTouched(true); apply.mutate() }}>{apply.isPending ? 'Saving…' : 'Save model'}</Button>{!isNew && <Button type="button" color="red" variant="subtle" leftSection={<Trash2 size={14} />} disabled={remove.isPending} onClick={() => remove.mutate()}>Remove</Button>}</div>
      {apply.error !== null && <ErrorDetail error={normalizeError(apply.error)} />}
      {remove.error !== null && <ErrorDetail error={normalizeError(remove.error)} />}
      {apply.isSuccess && <p className="settings-note">Saved. {apply.data.data.pending_restart.length > 0 ? 'A restart is required for pending changes; runtime facts still show the active configuration.' : 'The model catalog is available to Runtime Roles and new Agent requests.'}</p>}
    </article>
  )
}

type BooleanChoice = 'default' | 'true' | 'false'

function parseProviders(content: string): readonly ParsedProvider[] {
  const errors: ParseError[] = []
  const parsed: unknown = parseJsonc(content, errors, { allowTrailingComma: true })
  if (!isRecord(parsed) || !isRecord(parsed.providers)) return []
  return Object.entries(parsed.providers).map(([providerId, value]) => {
    const raw = isRecord(value) ? value : {}
    const options = isRecord(raw.options) ? raw.options : {}
    const models = isRecord(raw.models) ? raw.models : {}
    // The two shapes `options.apiKey` may take are distinguished here rather than in the editor, because
    // this is the only place that sees the raw value. An object is a reference to an environment variable;
    // a string is the key itself, which arrives as the Server's placeholder and never as the credential.
    const envReference = isRecord(options.apiKey) ? options.apiKey : {}
    return {
      providerId,
      raw,
      adapter: typeof raw.adapter === 'string' ? raw.adapter : '@ai-sdk/openai-compatible',
      options,
      envName: typeof envReference.env === 'string' ? envReference.env : '',
      storesKey: typeof options.apiKey === 'string' && options.apiKey.length > 0,
      models: Object.entries(models).map(([modelId, value]) => {
        const model = isRecord(value) ? value : {}
        return {
          modelId,
          raw: model,
          contextWindowTokens: numberOrNull(model.contextWindowTokens),
          maxOutputTokens: numberOrNull(model.maxOutputTokens),
          harnessProfile: stringOrNull(model.harnessProfile),
          usageReliable: booleanOrNull(model.usageReliable),
          cacheSupported: booleanOrNull(model.cacheSupported)
        }
      })
    }
  })
}

async function writeConfigValue(client: LensApiClient, document: ConfigDocument, path: (string | number)[], value: unknown, removeKey?: string, previous?: Record<string, unknown>) {
  const edits: ConfigEdit[] = []
  const renamed = removeKey !== undefined && removeKey !== path[path.length - 1]
  if (renamed) edits.push([[...path.slice(0, -1), removeKey], undefined])
  // Update only changed fields so comments and unknown settings survive edits to an existing entry.
  const writeChanged = (fieldPath: (string | number)[], before: unknown, after: unknown): void => {
    if (isRecord(before) && isRecord(after)) {
      for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) writeChanged([...fieldPath, key], before[key], after[key])
    } else if (JSON.stringify(before) !== JSON.stringify(after)) {
      edits.push([fieldPath, after])
    }
  }
  writeChanged(path, renamed ? undefined : previous, value)
  return saveConfig(client, document, ...edits)
}

function setOptionalBoolean(target: Record<string, unknown>, key: string, choice: BooleanChoice): void { if (choice === 'default') delete target[key]; else target[key] = choice === 'true' }
function effortsText(value: unknown): string { return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string').join(', ') : '' }
function setReasoningEffortsValue(target: Record<string, unknown>, value: string): void {
  if (!value.trim()) { delete target.reasoningEfforts; return }
  const values = value.split(',').map(item => item.trim())
  if (values.some(item => item.length === 0) || new Set(values).size !== values.length) throw inputError('Reasoning efforts must be unique, non-empty comma-separated values.')
  target.reasoningEfforts = values
}
function booleanChoice(value: boolean | null | undefined): BooleanChoice { return value === null || value === undefined ? 'default' : value ? 'true' : 'false' }
function booleanOrNull(value: unknown): boolean | null { return typeof value === 'boolean' ? value : null }
function numberOrNull(value: unknown): number | null { return typeof value === 'number' && Number.isFinite(value) ? value : null }
function stringOrNull(value: unknown): string | null { return typeof value === 'string' && value.length > 0 ? value : null }
function stringValue(value: unknown): string { return typeof value === 'string' ? value : '' }
function positiveNumber(value: string): number | null { const parsed = Number(value); return value.trim().length > 0 && Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null }
function isRecord(value: unknown): value is Record<string, unknown> { return typeof value === 'object' && value !== null && !Array.isArray(value) }
