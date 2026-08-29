export interface RunFailurePresentation {
  readonly credentialFailure: boolean
  readonly message: string
  readonly retryable: boolean
  readonly title: string
}

const RETRYABLE_RUN_ERRORS = new Set([
  'COMPACTION_FAILED',
  'MODEL_STREAM_FAILED',
  'PROVIDER_CREDENTIAL_MISSING'
])

export function runFailurePresentation(
  code: string,
  providerCredentialMissing: boolean
): RunFailurePresentation {
  const credentialFailure = code === 'PROVIDER_CREDENTIAL_MISSING'
    || (code === 'MODEL_STREAM_FAILED' && providerCredentialMissing)
  return {
    credentialFailure,
    message: credentialFailure
      ? 'Lens Core is missing the credential required by the selected model Provider.'
      : 'The model request ended before Lens received a complete response.',
    retryable: RETRYABLE_RUN_ERRORS.has(code),
    title: credentialFailure ? 'Model unavailable' : 'The response could not be completed'
  }
}
