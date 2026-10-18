import { LensApiError, ROUTE_BY_ID, type LensApiClient, type RouteDefinition } from '@lens/api-client'
import type { ArtifactMetadata, CallDetail, ResultDocument } from '@lens/contracts-types'
import { useMutation } from '@tanstack/react-query'

export type ResultHydration = 'none' | 'structured' | 'text'

/**
 * Shared `CALL-02` (Direct Call) helper, used by `ProjectModal.tsx`.
 *
 * A Direct Call is a genuinely different mechanism from the model calling a tool
 * during a Run: the client invokes a Capability directly by ID + arguments, with no
 * Task/Agent/Session involved at all (`CallDetail.agent_id` stays `null`). It is
 * async — `POST /api/v1/calls` (`CALL-02`) returns `202` with the Call in
 * `QUEUED`/`RUNNING` state, not the final output — so this polls `GET
 * /api/v1/calls/:call_id` (`CALL-03`) until the canonical `state` reaches
 * `'TERMINAL'`, then reads the Result via `GET /api/v1/results/:result_id`
 * (`RES-01`). Verified live against the real backend (2026-08-21): `glob`/`grep`/
 * `read_file` all round-trip through exactly this QUEUED → TERMINAL → Result path,
 * typically within ~1 poll tick. A failed Call still reaches `state: 'TERMINAL'`
 * with `outcome: 'failed'` and a `summary.error_code` (and still has a `result_id`,
 * whose Result text is a generic "The Capability execution failed." — the specific
 * `error_code` on the Call summary itself is the more useful signal to surface).
 */
export function useDirectCall(client: LensApiClient, hydration: ResultHydration = 'none') {
  return useMutation({
    mutationFn: async (input: {
      readonly capabilityId: string
      readonly arguments: Readonly<Record<string, unknown>>
      readonly workspaceId: string
    }): Promise<ResultDocument> => {
      const created = await client.request<{ readonly call_id: string }>({
        route: requireRoute('CALL-02'),
        body: {
          capability_id: input.capabilityId,
          arguments: input.arguments,
          workspace_id: input.workspaceId
        },
        idempotencyKey: crypto.randomUUID()
      })
      const callId = created.data.call_id
      const detail = await pollUntilTerminal(client, callId)
      if (detail.summary.outcome !== 'success') {
        throw new LensApiError({
          message: `The "${input.capabilityId}" call did not succeed.`,
          code: detail.summary.error_code ?? 'CALL_FAILED',
          retryable: false
        })
      }
      if (detail.result_id === null) {
        throw new LensApiError({ message: 'The call succeeded but produced no Result.', code: 'RESULT_NOT_FOUND' })
      }
      const result = await client.request<ResultDocument>({
        route: requireRoute('RES-01'),
        path: { result_id: detail.result_id }
      })
      return hydration === 'none' ? result.data : hydrateResult(client, result.data, hydration)
    }
  })
}

async function hydrateResult(
  client: LensApiClient,
  result: ResultDocument,
  hydration: Exclude<ResultHydration, 'none'>
): Promise<ResultDocument> {
  if (result.artifact_ids.length === 0
    || (hydration === 'structured' && result.structured !== null)
    || (hydration === 'text' && result.text !== null)) return result
  const mediaType = hydration === 'structured' ? 'application/json' : 'text/plain'
  for (const artifactId of result.artifact_ids) {
    const metadata = await client.request<ArtifactMetadata>({
      route: requireRoute('CORE-32'),
      path: { artifact_id: artifactId }
    })
    if (!metadata.data.media_type.toLowerCase().startsWith(mediaType)) continue
    const artifact = await client.artifact({
      route: requireRoute('ART-01'),
      path: { artifact_id: artifactId }
    })
    const content = await artifact.blob.text()
    if (hydration === 'text') return { ...result, text: content }
    try {
      const parsed: unknown = JSON.parse(content)
      const structured = isStructuredValue(parsed) && !Array.isArray(parsed)
        && Object.keys(parsed).length === 1 && 'structured_content' in parsed ? parsed.structured_content : parsed
      if (isStructuredValue(structured)) return { ...result, structured }
    } catch (cause) {
      throw new LensApiError({
        message: 'The structured Result Artifact is not valid JSON.',
        code: 'CLIENT_RESPONSE_INVALID',
        cause
      })
    }
  }
  return result
}

function isStructuredValue(value: unknown): value is Readonly<Record<string, unknown>> | readonly unknown[] {
  return typeof value === 'object' && value !== null
}

async function pollUntilTerminal(client: LensApiClient, callId: string, maxAttempts = 40): Promise<CallDetail> {
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const response = await client.request<CallDetail>({ route: requireRoute('CALL-03'), path: { call_id: callId } })
    if (response.data.summary.state === 'TERMINAL') return response.data
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
  throw new LensApiError({ message: 'The call did not finish in time.', code: 'CALL_TIMEOUT', retryable: true })
}

function requireRoute(id: string): RouteDefinition {
  const route = ROUTE_BY_ID.get(id)
  if (route === undefined) throw new Error(`Missing ${id} Route Catalog entry.`)
  return route
}
