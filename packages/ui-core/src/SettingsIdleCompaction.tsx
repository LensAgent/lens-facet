import { LensApiError, ROUTE_BY_ID, type LensApiClient } from '@lens/api-client'
import type { ConfigDocument } from '@lens/contracts-types'
import { Button, Switch, TextInput } from '@mantine/core'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { applyEdits, modify, parse, type ParseError } from 'jsonc-parser'
import { Save } from 'lucide-react'
import { useMemo, useState } from 'react'
import { ErrorDetail } from './RouteRunner.js'

interface Fields { readonly enabled: boolean; readonly minutes: string; readonly threshold: string }
interface Snapshot { readonly content: string; readonly digest: string; readonly fields: Fields; readonly hasCompaction: boolean; readonly valid: boolean }

export function SettingsIdleCompaction({ client, document }: { readonly client: LensApiClient; readonly document: ConfigDocument }) {
  const queryClient = useQueryClient()
  const current = useMemo(() => snapshot(document), [document])
  const [edit, setEdit] = useState<{ readonly base: Snapshot; readonly fields: Fields } | null>(null)
  const base = edit?.base ?? current
  const fields = edit?.fields ?? current.fields
  const dirty = JSON.stringify(fields) !== JSON.stringify(base.fields)
  const stale = edit !== null && document.file_digest !== base.digest
  const change = (patch: Partial<Fields>): void => setEdit(previous => {
    const origin = previous?.base ?? current
    const next = { ...(previous?.fields ?? origin.fields), ...patch }
    return JSON.stringify(next) === JSON.stringify(origin.fields) ? null : { base: origin, fields: next }
  })
  const save = useMutation({
    mutationFn: async () => {
      if (stale) throw new LensApiError({ code: 'CONFIG_CONFLICT', message: 'The configuration changed. Reload these settings before saving.' })
      if (!base.valid) throw new LensApiError({ code: 'CONFIG_INVALID', message: 'The configuration file is invalid.' })
      const idleMs = Number(fields.minutes) * 60_000
      const thresholdPercent = Number(fields.threshold)
      if (!Number.isSafeInteger(idleMs) || idleMs < 60_000 || idleMs > 604_800_000) throw new LensApiError({ code: 'CLIENT_INPUT_INVALID', message: 'Idle delay must be between one minute and seven days.' })
      if (!Number.isSafeInteger(thresholdPercent) || thresholdPercent < 1 || thresholdPercent > 100) throw new LensApiError({ code: 'CLIENT_INPUT_INVALID', message: 'Threshold must be an integer between 1 and 100.' })
      const idle = { enabled: fields.enabled, idleMs, thresholdPercent }
      const path = base.hasCompaction ? ['compaction', 'idle'] : ['compaction']
      const value = base.hasCompaction ? idle : { summaryMaxTokens: 8192, idle }
      const content = applyEdits(base.content, modify(base.content, path, value, { formattingOptions: { insertSpaces: true, tabSize: 2, eol: '\n' } }))
      const route = ROUTE_BY_ID.get('CFG-03')
      if (route === undefined) throw new Error('Missing CFG-03 Route Catalog entry.')
      return client.request<ConfigDocument>({ route, body: { content, expected_file_digest: base.digest } })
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
  return <section className="settings-agent-defaults" aria-label="Idle compaction">
    <h3>Idle compaction</h3>
    <Switch label="Enable idle compaction" checked={fields.enabled} onChange={event => change({ enabled: event.currentTarget.checked })} />
    <div className="settings-form-grid">
      <TextInput label="Idle delay (minutes)" type="number" min={1} max={10080} step="any" value={fields.minutes} onChange={event => change({ minutes: event.currentTarget.value })} />
      <TextInput label="Context threshold (%)" type="number" min={1} max={100} step={1} value={fields.threshold} onChange={event => change({ threshold: event.currentTarget.value })} />
    </div>
    <p className="settings-note">Each Agent also requires an explicit authorization. Background model requests may incur costs.</p>
    {stale && dirty && <p role="status">The configuration changed while these settings were open. Reload before saving.</p>}
    <div className="action-row">
      <Button type="button" leftSection={<Save size={15} />} disabled={!dirty || stale || save.isPending} loading={save.isPending} onClick={() => save.mutate()}>Save</Button>
      {stale && dirty && <Button type="button" variant="subtle" onClick={() => setEdit(null)}>Reload</Button>}
    </div>
    {save.error !== null && <ErrorDetail error={save.error instanceof LensApiError ? save.error : new LensApiError({ message: save.error.message })} />}
    {save.isSuccess && <p role="status">Saved.</p>}
  </section>
}

function snapshot(document: ConfigDocument): Snapshot {
  const content = document.content ?? ''
  const errors: ParseError[] = []
  const root = record(parse(content, errors, { allowTrailingComma: true }))
  const compaction = record(root?.compaction)
  const idle = record(compaction?.idle)
  return { content, digest: document.file_digest, hasCompaction: compaction !== null, valid: document.file_valid && root !== null && errors.length === 0,
    fields: { enabled: idle?.enabled === true, minutes: String((typeof idle?.idleMs === 'number' ? idle.idleMs : 600_000) / 60_000),
      threshold: String(typeof idle?.thresholdPercent === 'number' ? idle.thresholdPercent : 70) } }
}

function record(value: unknown): Readonly<Record<string, unknown>> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Readonly<Record<string, unknown>> : null
}
