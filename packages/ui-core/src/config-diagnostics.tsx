import type { ConfigDocument, ConfigOptionModel } from '@lens/contracts-types'

export function ConfigApplyStatus({ document }: { readonly document: Pick<ConfigDocument, 'pending_restart' | 'applied_hot'> }) {
  return <aside aria-label="Configuration application status" className="settings-note" role="status">
    {document.pending_restart.length > 0
      ? <><strong>Restart required</strong><p>Saved configuration has pending changes: {document.pending_restart.join(', ')}. Runtime facts show the configuration currently in use.</p></>
      : <p>No configuration changes are pending a restart.</p>}
    {document.applied_hot.length > 0 && <p>Applied without restart: {document.applied_hot.join(', ')}.</p>}
  </aside>
}

export function ConfigWarnings({ document }: { readonly document: Pick<ConfigDocument, 'validation_warnings'> }) {
  const warnings = document.validation_warnings ?? []
  if (warnings.length === 0) return null
  return (
    <aside aria-label="Configuration warnings" className="settings-note" role="status">
      <strong>Configuration warnings</strong>
      <ul>{warnings.map((warning, index) => (
        <li key={`${warning.path}:${warning.code}:${index}`}><code>{warning.code}</code> <code>{warning.path}</code>: {warning.message}</li>
      ))}</ul>
    </aside>
  )
}

export function ModelBudgetFacts({ option }: { readonly option: ConfigOptionModel | undefined }) {
  const threshold = option?.automatic_compaction_threshold_tokens
  const limit = option?.input_limit_tokens
  const source = option?.compaction_threshold_source
  const cacheMode = option?.effective_cache_mode
  const cacheReason = option?.cache_disabled_reason
  const cacheReasons = {
    global_disabled: 'Disabled in global cache settings.',
    profile_disabled: 'Disabled by the harness profile.',
    route_disabled: 'Disabled for this provider or model.',
    not_declared: 'No supported cache mode is configured for this model.'
  } as const
  return <>
    <div>
      <span>Automatic compaction threshold</span>
      <strong>{threshold === undefined ? 'Not provided by Core' : `${threshold.toLocaleString()} tokens`}</strong>
      <small>{threshold === undefined ? 'The connected Core has not reported its active threshold.'
        : `Compaction starts when the expected estimate reaches this threshold.${source === undefined ? '' : ` Source: ${source}.`} Save changes to refresh active values.`}</small>
    </div>
    <div>
      <span>Model input limit</span>
      <strong>{limit === undefined ? 'Not provided by Core' : `${limit.toLocaleString()} tokens`}</strong>
      <small>{option?.input_limit_estimate === 'safe'
        ? `Compaction also starts when the safe estimate exceeds this input limit.${option.token_estimate_version === undefined ? '' : ` Estimator version: ${option.token_estimate_version}.`}`
        : 'Compaction also starts when the estimate exceeds this input limit.'}</small>
    </div>
    <div>
      <span>Effective prompt cache mode</span>
      <strong>{cacheMode ?? 'Not provided by Core'}</strong>
      <small>{cacheMode === undefined || cacheReason === undefined ? 'The connected Core has not reported its active cache settings.'
        : cacheReason === null ? 'Active Lens cache settings for this model.' : cacheReasons[cacheReason]}
        {cacheMode === 'off' ? ' Provider-managed automatic caching may still apply.' : ''}</small>
    </div>
  </>
}
