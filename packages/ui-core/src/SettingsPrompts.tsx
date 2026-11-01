import { LensApiError, ROUTE_BY_ID, type LensApiClient } from '@lens/api-client'
import type { ConfigDocument } from '@lens/contracts-types'
import { Button, Textarea } from '@mantine/core'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { applyEdits, modify, parse } from 'jsonc-parser'
import { RotateCcw, Save } from 'lucide-react'
import { useMemo, useState } from 'react'
import { ErrorDetail } from './RouteRunner.js'

type PromptLayer = 'system' | 'initial' | 'compaction'
interface PromptSnapshot {
  readonly content: string
  readonly fileDigest: string
  readonly text: string
  readonly version: number
}

export function PromptSettings({ client, document, initialSupported }: { readonly client: LensApiClient; readonly document: ConfigDocument; readonly initialSupported: boolean }) {
  return <section className="settings-agent-defaults" aria-label="User instructions">
    <h3>User instructions</h3>
    <PromptEditor client={client} document={document} layer="system" label="Additional system instructions" />
    {initialSupported && <PromptEditor client={client} document={document} layer="initial" label="Default initial instructions for new sessions" />}
    <PromptEditor client={client} document={document} layer="compaction" label="Additional summary instructions" />
  </section>
}

function PromptEditor({ client, document, layer, label }: {
  readonly client: LensApiClient
  readonly document: ConfigDocument
  readonly layer: PromptLayer
  readonly label: string
}) {
  const queryClient = useQueryClient()
  const current = useMemo(() => snapshot(document, layer), [document, layer])
  const [edit, setEdit] = useState<{ readonly base: PromptSnapshot; readonly draft: string } | null>(null)
  const base = edit?.base ?? current
  const draft = edit?.draft ?? current.text
  const dirty = draft !== base.text
  const stale = edit !== null && document.file_digest !== base.fileDigest
  const setDraft = (value: string): void => setEdit(previous => {
    const origin = previous?.base ?? current
    return value === origin.text ? null : { base: origin, draft: value }
  })
  const save = useMutation({
    mutationFn: async () => {
      if (stale) throw new LensApiError({ code: 'CONFIG_CONFLICT', message: 'The configuration changed. Reload this instruction before saving.' })
      if (draft.length > 0 && draft.trim().length === 0) throw new LensApiError({ code: 'CLIENT_INPUT_INVALID', message: 'Instructions cannot contain only whitespace.' })
      if (!Number.isSafeInteger(base.version + 1)) throw new LensApiError({ code: 'CLIENT_INPUT_INVALID', message: 'The instruction version is too large.' })
      const value = { version: base.version + 1, content: draft }
      const content = applyEdits(base.content, modify(base.content, ['userPrompts', layer], value,
        { formattingOptions: { insertSpaces: true, tabSize: 2, eol: '\n' } }))
      const route = ROUTE_BY_ID.get('CFG-03')
      if (route === undefined) throw new Error('Missing CFG-03 Route Catalog entry.')
      return client.request<ConfigDocument>({ route, body: { content, expected_file_digest: base.fileDigest } })
    },
    onSuccess: response => {
      queryClient.setQueryData(['lens-settings', 'config'], response)
      setEdit(null)
      void queryClient.invalidateQueries({ queryKey: ['lens-settings', 'config-options'] })
    },
    onError: error => {
      if (error instanceof LensApiError && error.code === 'CONFIG_CONFLICT') void queryClient.invalidateQueries({ queryKey: ['lens-settings', 'config'] })
    }
  })
  return <article className="settings-provider settings-role-editor">
    <header><strong>{label}</strong><span>{base.version === 0 ? 'Default' : `${base.text.length === 0 ? 'Default · ' : ''}Version ${base.version}`}</span></header>
    <Textarea aria-label={label} value={draft} maxLength={32768} minRows={4} onChange={event => setDraft(event.currentTarget.value)} />
    <details><summary>Preview</summary><pre className="operation-data">{draft || 'No additional instructions.'}</pre></details>
    {stale && dirty && <p role="status">The configuration changed while this draft was open. Reload before saving.</p>}
    <div className="action-row">
      <Button type="button" leftSection={<Save size={15} />} disabled={!dirty || stale || save.isPending} loading={save.isPending} onClick={() => save.mutate()}>Save</Button>
      <Button type="button" variant="subtle" leftSection={<RotateCcw size={15} />} disabled={save.isPending || draft.length === 0} onClick={() => setDraft('')}>Use default</Button>
      {stale && dirty && <Button type="button" variant="subtle" onClick={() => setEdit(null)}>Reload</Button>}
    </div>
    {save.error !== null && <ErrorDetail error={save.error instanceof LensApiError ? save.error : new LensApiError({ message: save.error.message })} />}
    {save.isSuccess && <p role="status">Saved for new requests.</p>}
  </article>
}

function snapshot(document: ConfigDocument, layer: PromptLayer): PromptSnapshot {
  const content = document.content ?? ''
  const value: unknown = parse(content)
  const prompts = record(record(value)?.userPrompts)
  const prompt = record(prompts?.[layer])
  return { content, fileDigest: document.file_digest, text: typeof prompt?.content === 'string' ? prompt.content : '',
    version: typeof prompt?.version === 'number' && Number.isSafeInteger(prompt.version) && prompt.version > 0 ? prompt.version : 0 }
}

function record(value: unknown): Readonly<Record<string, unknown>> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Readonly<Record<string, unknown>> : null
}
