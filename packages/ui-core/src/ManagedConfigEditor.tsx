import { normalizeError, pairingGuidance, ROUTE_BY_ID, type LensApiClient } from '@lens/api-client'
import { Alert, Button, Select, Stack, Textarea } from '@mantine/core'
import { useQuery } from '@tanstack/react-query'
import { useState, type ReactNode } from 'react'
import type { ClientAccess } from '@lens/contracts-types'

function route(id: string) {
  const value = ROUTE_BY_ID.get(id)
  if (!value) throw new Error('Configuration route unavailable.')
  return value
}

export function StrongTrustOnly({ client, children }: { readonly client: LensApiClient; readonly children: ReactNode }) {
  const access = useQuery({ queryKey: ['client-access'], queryFn: async () => (await client.request<ClientAccess>({ route: route('ACCESS-01') })).data })
  if (access.isPending) return <Alert>Checking configuration access…</Alert>
  if (access.error) return <AccessError error={access.error} />
  return access.data?.permissions.includes('config.read') === true ? children : <AccessError />
}

function AccessError({ error }: { readonly error?: unknown }) {
  const failure = error === undefined ? null : normalizeError(error)
  const guidance = pairingGuidance(failure?.code ?? 'STRONG_TRUST_REQUIRED')
  return <Alert color="yellow" title={guidance?.title ?? 'Could not check configuration access'}>
    {guidance?.detail ?? failure?.message}
  </Alert>
}

export function ManagedConfigEditor({ client }: { readonly client: LensApiClient }) {
  const access = useQuery({ queryKey: ['client-access'], queryFn: async () => (await client.request<ClientAccess>({ route: route('ACCESS-01') })).data })
  const readable = access.data?.permissions.includes('config.read') === true && access.data.permissions.includes('credential.reveal')
  const writable = readable && access.data?.permissions.includes('config.write') === true
  const files = useQuery({ queryKey: ['managed-config-files'], enabled: readable, queryFn: async () => (await client.request<readonly { id: string }[]>({ route: route('CFG-04') })).data })
  const [file, setFile] = useState<string | null>(null)
  const [source, setSource] = useState('')
  const [digest, setDigest] = useState('')
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  async function load(): Promise<void> {
    if (!file) return
    setBusy(true)
    setDigest('')
    setSource('')
    try {
      const value = await client.request<{ content: string; file_digest: string }>({ route: route('CFG-05'), path: { file_id: file } })
      setSource(value.data.content)
      setDigest(value.data.file_digest)
      setStatus('Loaded complete source. Changes to some files require restart.')
    } catch { setStatus('Could not read this configuration. Check client permissions.') }
    finally { setBusy(false) }
  }
  async function save(): Promise<void> {
    if (!file || !digest) return
    setBusy(true)
    try {
      await client.request({ route: route('CFG-06'), path: { file_id: file }, body: { content: source, expected_file_digest: digest } })
      setDigest('')
      setSource('')
      setStatus('Saved. Reload before editing again; permission changes apply immediately.')
      await access.refetch()
    } catch { setStatus('Save failed. Verify permissions and reload if the file changed.') }
    finally { setBusy(false) }
  }
  if (access.isPending) return <Alert>Checking configuration access…</Alert>
  if (access.error) return <AccessError error={access.error} />
  if (!readable) return <AccessError />
  return <Stack>
    <Select label="Configuration file" data={(files.data ?? []).map(entry => entry.id)} value={file} disabled={busy} onChange={value => { setFile(value); setSource(''); setDigest('') }} />
    <Button disabled={!file || busy} onClick={() => { void load() }}>Load complete source</Button>
    <Textarea label="Configuration source (includes secrets)" value={source} onChange={event => setSource(event.currentTarget.value)} minRows={12} autosize disabled={!digest || busy || !writable} spellCheck={false} autoComplete="off" />
    <Button disabled={!digest || busy || !writable} onClick={() => { void save() }}>Save configuration</Button>
    {status && <Alert>{status}</Alert>}
  </Stack>
}
