import { requireRoute, LensApiError, type LensApiClient } from '@lens/api-client'
import type { ArtifactMetadata, CallDetail, ResultDocument } from '@lens/contracts-types'
import { useMutation } from '@tanstack/react-query'

export type ResultHydration = 'none' | 'structured' | 'text'

interface DirectCallInput {
  readonly capabilityId: string
  readonly arguments: Readonly<Record<string, unknown>>
  readonly workspaceId: string
  readonly agentId: string
}

/** Direct Calls belong to the selected Agent and run without starting a model Run. */
export async function submitDirectCall(client: LensApiClient, input: DirectCallInput): Promise<string> {
  const created = await client.request<{ readonly call_id: string }>({
    route: requireRoute('CALL-02'),
    body: {
      capability_id: input.capabilityId,
      arguments: input.arguments,
      workspace_id: input.workspaceId,
      agent_id: input.agentId
    },
    idempotencyKey: crypto.randomUUID()
  })
  return created.data.call_id
}

export function useDirectCall(client: LensApiClient, hydration: ResultHydration = 'none') {
  return useMutation({
    mutationFn: async (input: DirectCallInput): Promise<ResultDocument> => {
      const callId = await submitDirectCall(client, input)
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
      if (isStructuredValue(parsed)) return { ...result, structured: parsed }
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
