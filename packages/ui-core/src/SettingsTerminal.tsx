import type { LensApiClient } from '@lens/api-client'
import type { ConfigDocument } from '@lens/contracts-types'
import { Button, TextInput } from '@mantine/core'
import { findNodeAtLocation, getNodeValue, parseTree } from 'jsonc-parser'
import { useMemo, useState } from 'react'
import { saveConfig, useConfigDraftSave } from './save-config.js'

const defaults = { columns: '128', rows: '48', font: 'GNU Unifont', fontSize: '12', scale: '1' }
const numericFields = [
  ['columns', 'Columns', 2, 512], ['rows', 'Rows', 2, 256],
  ['fontSize', 'Font size (pt)', 6, 36], ['scale', 'Screenshot scale', 0.25, 2]
] as const

function terminalFields(content: string) {
  const root = parseTree(content, [], { allowTrailingComma: true })
  const fields = { ...defaults }
  if (root) for (const key of Object.keys(defaults) as (keyof typeof defaults)[]) {
    const node = findNodeAtLocation(root, ['worker', 'terminal', key])
    if (node) fields[key] = String(getNodeValue(node))
  }
  return fields
}

export function SettingsTerminal({ client, document }: { client: LensApiClient; document: ConfigDocument }) {
  const current = useMemo(() => terminalFields(document.content ?? ''), [document.content])
  const [draft, setDraft] = useState<{ digest: string; fields: typeof defaults }>()
  const fields = draft?.fields ?? current
  const stale = draft && draft.digest !== document.file_digest
  const change = (key: keyof typeof defaults, value: string) =>
    setDraft({ digest: draft?.digest ?? document.file_digest, fields: { ...fields, [key]: value } })
  const save = useConfigDraftSave(() => saveConfig(client, document, [['worker', 'terminal'], {
    columns: Number(fields.columns), rows: Number(fields.rows), font: fields.font.trim(),
    fontSize: Number(fields.fontSize), scale: Number(fields.scale)
  }]), () => setDraft(undefined))
  return <form className="settings-agent-defaults" aria-label="Terminal defaults" onSubmit={event => {
    event.preventDefault()
    if (draft && !stale && document.file_valid && fields.font.trim() && !save.isPending) save.mutate()
  }}>
    <h3>Terminal defaults</h3>
    <p className="settings-note">New terminals start at this size unless the caller overrides it. Screenshot scale only affects the image.</p>
    <div className="settings-form-grid">
      {numericFields.map(([key, label, min, max]) =>
        <TextInput key={key} label={label} type="number" min={min} max={max} step={key === 'columns' || key === 'rows' ? 1 : 'any'}
          disabled={save.isPending} required value={fields[key]} onChange={event => change(key, event.currentTarget.value)} />)}
      <TextInput label="Terminal font" disabled={save.isPending} maxLength={256} required value={fields.font}
        onChange={event => change('font', event.currentTarget.value)} />
    </div>
    <div className="action-row">
      <Button type="submit" disabled={!draft || stale || !fields.font.trim() || !document.file_valid} loading={save.isPending}>Save terminal defaults</Button>
      {draft && <Button variant="subtle" disabled={save.isPending} onClick={() => setDraft(undefined)}>Reload</Button>}
    </div>
    {stale && <p role="alert">The configuration changed. Reload before editing.</p>}
    {save.error && <p role="alert">{save.error.message}</p>}
    {save.isSuccess && !draft && <p role="status">Saved terminal defaults.</p>}
  </form>
}
