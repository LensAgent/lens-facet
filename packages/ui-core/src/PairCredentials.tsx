import { normalizeError, pairingGuidance, type LensApiClient } from '@lens/api-client'
import { Alert, Button, Stack, Text } from '@mantine/core'
import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'

export function PairCredentials({ client, reconnect }: { readonly client: LensApiClient; readonly reconnect: () => void }) {
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const queries = useQueryClient()
  const forget = async (): Promise<void> => {
    setBusy(true)
    try {
      await client.forgetPairing()
      queries.clear()
      setStatus('Browser connection forgotten. Restore this device in Launcher to connect again.')
      reconnect()
    } catch (error) {
      const failure = normalizeError(error)
      setStatus(pairingGuidance(failure.code)?.detail ?? failure.message)
    } finally { setBusy(false) }
  }
  return <Stack className="pair-credentials" gap="xs">
    <Text size="sm">Device pairing</Text>
    <Text size="xs">Approved devices reconnect automatically. No credential needs to be copied.</Text>
    <Button size="xs" variant="subtle" loading={busy} onClick={() => { void forget() }}>Forget this browser</Button>
    {status && <Alert>{status}</Alert>}
  </Stack>
}
