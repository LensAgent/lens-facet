import type { LensApiClient } from '@lens/api-client'
import type { ConfigDocument } from '@lens/contracts-types'
import { describe, expect, it, vi } from 'vitest'
import { editConfigValue, writeConfigDocument } from './config-editor.js'

const document: ConfigDocument = {
  content: '{\n  // retained\n  "roles": { "agent": { "model": "openai/gpt-5" } }\n}\n',
  content_omitted: false,
  file_size_bytes: '76',
  file_digest: 'sha256:file',
  active_config_digest: 'sha256:active',
  file_valid: true,
  validation_errors: [],
  applied_hot: [],
  pending_restart: []
}

describe('shared JSONC config editor', () => {
  it('returns the original document text when the target value is unchanged', async () => {
    const request = vi.fn()
    const client = { request } as unknown as LensApiClient
    const nextContent = editConfigValue(document.content ?? '', ['roles', 'agent', 'model'], 'openai/gpt-5')

    expect(nextContent).toBe(document.content)
    await expect(writeConfigDocument(client, document, nextContent)).resolves.toBe(document)
    expect(request).not.toHaveBeenCalled()
  })

  it('preserves comments while editing a real value', () => {
    const nextContent = editConfigValue(document.content ?? '', ['roles', 'agent', 'model'], 'openai/gpt-6')
    expect(nextContent).toContain('// retained')
    expect(nextContent).toContain('openai/gpt-6')
  })
})
