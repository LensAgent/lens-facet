import { LensApiError, ROUTE_BY_ID, type LensApiClient, type RouteDefinition } from '@lens/api-client'
import type { ConfigDocument, ValidateConfigResponse } from '@lens/contracts-types'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { applyEdits, modify, parse as parseJsonc, type ParseError } from 'jsonc-parser'
import { useEffect, useState } from 'react'
import { ErrorDetail } from './RouteRunner.js'

const CONFIG_QUERY_KEY = ['lens-settings', 'config']

interface ParsedProvider {
  readonly providerId: string
  readonly adapter: string
  readonly envName: string
}

/**
 * Models tab (Phase 4). Implements the documented Read-Modify-Write flow for Config
 * (`CFG-01` → targeted edit → `CFG-02` → `CFG-03` with CAS), per
 * `docs/design/webui-chat-redesign-plan.md` §2.
 *
 * The mockup shows a literal "Enter your API key" text field, but the real Config
 * schema (`apps/server/src/modules/config/schema.ts` in the `lens-core` backend,
 * `SecretReference = { env: string, optional?: boolean }`, `additionalProperties:
 * false`) makes it structurally impossible to store a literal secret in
 * `config/lens.jsonc`. This UI instead lets the user set the *environment variable
 * name* the backend should read the key from; the actual secret must be set as a
 * real environment variable on the machine running `lens-core`.
 */
export function SettingsModels({ client }: { readonly client: LensApiClient }) {
  const configQuery = useQuery({
    queryKey: CONFIG_QUERY_KEY,
    queryFn: async ({ signal }) => client.request<ConfigDocument>({ route: requireRoute('CFG-01'), signal }),
    meta: { readRoute: '/api/v1/config' }
  })

  if (configQuery.isPending) return <div className="empty-state">Loading configuration…</div>
  if (configQuery.error) return <ErrorDetail error={normalizeError(configQuery.error)} />

  const document = configQuery.data.data
  if (document.content_omitted || document.content === null) {
    return (
      <div className="settings-section">
        <p className="settings-intro">
          The on-disk configuration candidate is larger than this UI edits inline (over 2 MiB).
          Use &quot;Open configuration file&quot; instead.
        </p>
      </div>
    )
  }

  const providers = parseProviders(document.content)
  if (providers.length === 0) {
    return <div className="empty-state">No providers are configured in <code>config/lens.jsonc</code>.</div>
  }

  return (
    <div className="settings-section">
      <p className="settings-intro">
        API keys are never stored in the config file directly — the schema only accepts{' '}
        <code>{'{ "env": "VAR_NAME" }'}</code>. Set the actual secret as a real environment
        variable on the machine running <code>lens-core</code>.
      </p>
      {providers.map((provider) => (
        <ProviderCard key={provider.providerId} client={client} document={document} provider={provider} />
      ))}
    </div>
  )
}

function ProviderCard({
  client,
  document,
  provider
}: {
  readonly client: LensApiClient
  readonly document: ConfigDocument
  readonly provider: ParsedProvider
}) {
  const queryClient = useQueryClient()
  const [envName, setEnvName] = useState(provider.envName)
  useEffect(() => setEnvName(provider.envName), [provider.envName])

  const apply = useMutation({
    mutationFn: async (): Promise<ConfigDocument> => {
      const content = document.content
      if (content === null) throw new Error('Config content is unavailable.')
      const edits = modify(
        content,
        ['providers', provider.providerId, 'options', 'apiKey'],
        { env: envName.trim() },
        { formattingOptions: { insertSpaces: true, tabSize: 2, eol: '\n' } }
      )
      const nextContent = applyEdits(content, edits)

      const validation = await client.request<ValidateConfigResponse>({
        route: requireRoute('CFG-02'),
        body: { content: nextContent }
      })
      if (!validation.data.valid) {
        throw new LensApiError({
          message: 'The updated configuration failed validation.',
          code: 'CONFIG_INVALID',
          details: { errors: validation.data.errors }
        })
      }

      const response = await client.request<ConfigDocument>({
        route: requireRoute('CFG-03'),
        body: { content: nextContent, expected_file_digest: document.file_digest }
      })
      return response.data
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: CONFIG_QUERY_KEY })
    }
  })

  const changed = envName.trim() !== provider.envName
  const invalid = envName.trim().length === 0

  return (
    <div className="settings-provider">
      <header>
        <strong>{provider.providerId}</strong>
        <code>{provider.adapter}</code>
      </header>
      <label>
        <span>Environment variable name</span>
        <input
          value={envName}
          placeholder="e.g. OPENAI_API_KEY"
          onChange={(event) => setEnvName(event.target.value)}
        />
      </label>
      <div className="action-row">
        <button
          type="button"
          className="button button--primary"
          disabled={!changed || invalid || apply.isPending}
          onClick={() => apply.mutate()}
        >
          {apply.isPending ? 'Applying…' : 'Apply'}
        </button>
      </div>
      {apply.error !== null && <ErrorDetail error={normalizeError(apply.error)} />}
      {apply.isSuccess && (
        <p className="settings-note">
          Saved.
          {apply.data.pending_restart.length > 0
            ? ` Some changes require a restart to take effect: ${apply.data.pending_restart.join(', ')}.`
            : ' Applied without a restart.'}
        </p>
      )}
    </div>
  )
}

function parseProviders(content: string): readonly ParsedProvider[] {
  const errors: ParseError[] = []
  const parsed: unknown = parseJsonc(content, errors, { allowTrailingComma: true })
  if (typeof parsed !== 'object' || parsed === null) return []
  const providers = (parsed as Record<string, unknown>).providers
  if (typeof providers !== 'object' || providers === null) return []
  return Object.entries(providers as Record<string, unknown>).map(([providerId, value]) => {
    const record = (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>
    const adapter = typeof record.adapter === 'string' ? record.adapter : 'unknown adapter'
    const options = (typeof record.options === 'object' && record.options !== null ? record.options : {}) as Record<string, unknown>
    const apiKey = (typeof options.apiKey === 'object' && options.apiKey !== null ? options.apiKey : {}) as Record<string, unknown>
    const envName = typeof apiKey.env === 'string' ? apiKey.env : ''
    return { providerId, adapter, envName }
  })
}

function requireRoute(id: string): RouteDefinition {
  const route = ROUTE_BY_ID.get(id)
  if (route === undefined) throw new Error(`Missing ${id} Route Catalog entry.`)
  return route
}

function normalizeError(error: unknown): LensApiError {
  if (error instanceof LensApiError) return error
  return new LensApiError({ message: error instanceof Error ? error.message : 'The operation failed.' })
}
