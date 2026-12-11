import { requireRoute, type LensApiClient } from '@lens/api-client'
import type { ConfigDocument } from '@lens/contracts-types'

export async function saveConfig(client: LensApiClient, document: ConfigDocument, content: string): Promise<ConfigDocument> {
  const response = await client.request<ConfigDocument>({
    route: requireRoute('CFG-03'),
    body: { content, expected_file_digest: document.file_digest }
  })
  return response.data
}
