import { requireRoute, type LensApiClient } from '@lens/api-client'
import type { ArtifactMetadata, ResultDocument } from '@lens/contracts-types'
import { useEffect, useState } from 'react'

export function TerminalScreenshot({ client, result }: { client: LensApiClient; result: ResultDocument }) {
  const data = result.structured
  if (!data || !('view' in data) || data.view !== 'screenshot' || !('terminal_id' in data) || !result.artifact_ids.length) return null
  return <Screenshot key={`${client.scopeKey}:${result.result_id}`} client={client} ids={result.artifact_ids} />
}

function Screenshot({ client, ids }: { client: LensApiClient; ids: readonly string[] }) {
  const [image, setImage] = useState<string>()
  const [error, setError] = useState<string>()
  useEffect(() => {
    const controller = new AbortController()
    let url: string | undefined
    const { signal } = controller
    async function load() {
      for (const id of ids) {
        const path = { artifact_id: id }
        const { data } = await client.request<ArtifactMetadata>({ route: requireRoute('CORE-32'), path, signal })
        if (data.media_type.split(';')[0] !== 'image/png') continue
        const { blob, mediaType } = await client.artifact({ route: requireRoute('ART-01'), path, signal })
        if (signal.aborted) return
        if (mediaType.split(';')[0] !== 'image/png') throw new Error('The terminal screenshot is not a PNG.')
        url = URL.createObjectURL(blob)
        setImage(url)
        setError(undefined)
        return
      }
      throw new Error('No terminal screenshot is available.')
    }
    void load().catch((reason: unknown) => {
      if (!signal.aborted) setError(reason instanceof Error ? reason.message : 'Could not load the screenshot.')
    })
    return () => {
      controller.abort()
      if (url) URL.revokeObjectURL(url)
    }
  }, [client, ids])
  if (error) return <p role="alert">{error}</p>
  return image ? <img alt="Terminal screenshot" src={image} style={{ maxWidth: '100%' }} /> : <p role="status">Loading screenshot…</p>
}
