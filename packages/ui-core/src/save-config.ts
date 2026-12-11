import { LensApiError, requireRoute, type ApiResponse, type LensApiClient } from '@lens/api-client'
import type { ConfigDocument } from '@lens/contracts-types'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { applyEdits, modify, type JSONPath } from 'jsonc-parser'
import { CONFIG_OPTIONS_QUERY_KEY, CONFIG_QUERY_KEY } from './config-queries.js'

// jsonc-parser deletes a field for undefined and writes a literal null for null.
export type ConfigEdit = readonly [path: JSONPath, value: unknown]
const formatting = { formattingOptions: { insertSpaces: true, tabSize: 2, eol: '\n' } }

export async function saveConfig(
  client: LensApiClient,
  source: Pick<ConfigDocument, 'content' | 'file_digest'>,
  ...edits: ConfigEdit[]
): Promise<ApiResponse<ConfigDocument>> {
  let content = source.content
  if (content === null) throw new Error('Config content is unavailable.')
  for (const [path, value] of edits) content = applyEdits(content, modify(content, path, value, formatting))
  return client.request<ConfigDocument>({
    route: requireRoute('CFG-03'),
    body: { content, expected_file_digest: source.file_digest }
  })
}

// The draft belongs to the starting revision. Only an accepted write may clear it.
export function useConfigDraftSave(save: () => Promise<ApiResponse<ConfigDocument>>, clearDraft: () => void) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: save,
    onSuccess: response => {
      queryClient.setQueryData(CONFIG_QUERY_KEY, response)
      clearDraft()
      void queryClient.invalidateQueries({ queryKey: CONFIG_OPTIONS_QUERY_KEY })
    },
    onError: error => {
      if (error instanceof LensApiError && error.code === 'CONFIG_CONFLICT') void queryClient.invalidateQueries({ queryKey: CONFIG_QUERY_KEY })
    }
  })
}
