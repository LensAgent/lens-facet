import { normalizeError, pairingGuidance, ROUTE_BY_ID, type LensApiClient } from '@lens/api-client'
import { Alert, Button, PasswordInput, Stack, Text } from '@mantine/core'
import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'

export function PairCredentials({ client, reconnect }: { readonly client: LensApiClient; readonly reconnect: () => void }) {
  const [credential, setCredential] = useState('')
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const queries = useQueryClient()
  const connect = async (): Promise<void> => {
    setBusy(true)
    try {
      client.setPairCredential(credential)
      setCredential('')
      queries.clear()
      const route = ROUTE_BY_ID.get('ACCESS-01')
      if (!route) throw new Error('Access route unavailable.')
      const result = await client.request<{ strong_trust: boolean }>({ route })
      setStatus(result.data.strong_trust ? 'Strongly trusted client' : 'Read-only client')
      reconnect()
    } catch (error) {
      client.setPairCredential('')
      const failure = normalizeError(error)
      setStatus(pairingGuidance(failure.code)?.detail ?? failure.message)
    } finally { setBusy(false) }
  }
  return <Stack className="pair-credentials" gap="xs">
    <Text size="sm">Pair credential</Text>
    <PasswordInput size="sm" w="100%" aria-label="Pair credential" value={credential} onChange={event => setCredential(event.currentTarget.value)} autoComplete="off" />
    <Button size="xs" loading={busy} disabled={!credential.trim()} onClick={() => { void connect() }}>Connect</Button>
    <Button size="xs" variant="subtle" onClick={() => { client.setPairCredential(''); setCredential(''); queries.clear(); setStatus('Credential cleared'); reconnect() }}>Clear credential</Button>
    <Text size="xs">Saved in this browser and restored after refresh. Clear credential removes it. Browser storage is accessible to scripts on this site; use a trusted device.</Text>
    {status && <Alert>{status}</Alert>}
  </Stack>
}
