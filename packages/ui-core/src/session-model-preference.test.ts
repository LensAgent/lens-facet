import { describe, expect, it } from 'vitest'
import { resolveModelPreference, type ModelOption } from './session-model-preference.js'

/**
 * The composer's remembered model is a browser preference, so it survives config changes and follows the
 * browser between installs. Core rejects an unknown `model_reference` with `MODEL_NOT_FOUND` rather than
 * ignoring it, so an unchecked stale value does not degrade the request -- it makes creating a Session
 * impossible, from a value the reader never typed and cannot see.
 */
const available: readonly ModelOption[] = [
  { model_reference: 'openai/gpt-5', allowed_reasoning_efforts: ['none', 'low', 'medium', 'high'] },
  { model_reference: 'porkkey/@bedrock-eus2/us.anthropic.claude-sonnet-5', allowed_reasoning_efforts: ['none'] }
]

describe('resolveModelPreference', () => {
  it('keeps a model the backend offers', () => {
    expect(resolveModelPreference({ modelReference: 'openai/gpt-5', modelReasoningEffort: 'high' }, available))
      .toEqual({ modelReference: 'openai/gpt-5', modelReasoningEffort: 'high', discarded: false })
  })

  it('discards a model the backend does not have, and the effort with it', () => {
    // The exact failure: config said `porkkey`, the browser had `porkey` cached from another install.
    expect(resolveModelPreference({ modelReference: 'porkey/@bedrock-eus2/us.anthropic.claude-sonnet-5', modelReasoningEffort: 'high' }, available))
      .toEqual({ modelReference: null, modelReasoningEffort: null, discarded: true })
  })

  it('discards an effort the chosen model does not allow, keeping the model', () => {
    // A Harness Profile can restrict a model to `none`; an effort remembered from a model that allowed
    // `high` is rejected just as hard as an unknown model.
    expect(resolveModelPreference({ modelReference: 'porkkey/@bedrock-eus2/us.anthropic.claude-sonnet-5', modelReasoningEffort: 'high' }, available))
      .toEqual({ modelReference: 'porkkey/@bedrock-eus2/us.anthropic.claude-sonnet-5', modelReasoningEffort: null, discarded: true })
  })

  it('leaves an empty preference alone', () => {
    expect(resolveModelPreference({ modelReference: null, modelReasoningEffort: null }, available))
      .toEqual({ modelReference: null, modelReasoningEffort: null, discarded: false })
  })

  it('keeps an effort with no model, letting the Role default judge it', () => {
    expect(resolveModelPreference({ modelReference: null, modelReasoningEffort: 'medium' }, available))
      .toEqual({ modelReference: null, modelReasoningEffort: 'medium', discarded: false })
  })

  it('does not discard anything when the catalogue has not loaded', () => {
    // An empty list means the options request has not answered, not that nothing is configured. Treating
    // that as "everything is invalid" would wipe a good preference on a slow network.
    expect(resolveModelPreference({ modelReference: 'openai/gpt-5', modelReasoningEffort: 'high' }, []))
      .toEqual({ modelReference: 'openai/gpt-5', modelReasoningEffort: 'high', discarded: false })
  })
})
