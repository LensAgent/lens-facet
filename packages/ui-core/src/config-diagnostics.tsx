import type { ConfigDocument, ConfigOptionModel } from '@lens/contracts-types'

export function ConfigWarnings({ document }: { readonly document: Pick<ConfigDocument, 'validation_warnings'> }) {
  const warnings = document.validation_warnings ?? []
  if (warnings.length === 0) return null
  return (
    <aside aria-label="Configuration warnings" className="settings-note" role="status">
      <strong>Configuration warnings</strong>
      <ul>{warnings.map((warning, index) => (
        <li key={`${warning.path}:${warning.code}:${index}`}><code>{warning.path}</code>: {warning.message}</li>
      ))}</ul>
    </aside>
  )
}

export function ModelBudgetFacts({ option }: { readonly option: ConfigOptionModel | undefined }) {
  const threshold = option?.automatic_compaction_threshold_tokens
  const limit = option?.input_limit_tokens
  const source = option?.compaction_threshold_source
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
  </>
}
