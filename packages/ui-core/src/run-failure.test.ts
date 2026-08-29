import { describe, expect, it } from 'vitest'
import { runFailurePresentation } from './run-failure.js'

describe('Run failure presentation', () => {
  it('turns the legacy stream error into a credential action when the Provider is unavailable', () => {
    expect(runFailurePresentation('MODEL_STREAM_FAILED', true)).toMatchObject({
      credentialFailure: true,
      retryable: true,
      title: 'Model unavailable'
    })
  })

  it('does not offer retry for deterministic failures', () => {
    expect(runFailurePresentation('CONTEXT_LIMIT_EXCEEDED', false)).toMatchObject({
      credentialFailure: false,
      retryable: false
    })
  })
})
