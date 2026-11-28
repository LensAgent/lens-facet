import type { ConfigOptions, SessionSummary } from '@lens/contracts-types'
import type { LensApiClient } from '@lens/api-client'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { queryKeys } from '@lens/domain'
import { requireRoute } from './OperationsPrimitives.js'
import { dedupeName } from './folder-naming.js'
import { NEW_SESSION_TITLE } from './session-title.js'
import { getPreferences, setPreferences } from './local-preferences.js'
import { resolveModelPreference } from './session-model-preference.js'

export function useCreateTaskSession(client: LensApiClient, taskId: string, sessions: readonly SessionSummary[], onCreated: (session: SessionSummary) => void) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (): Promise<SessionSummary> => {
      const preferences = getPreferences()
      // Checked against the connected backend before it is sent. The remembered model is a browser
      // preference and outlives any config change, so it can name a Provider this Core does not have --
      // and Core answers the whole request with `MODEL_NOT_FOUND` rather than ignoring the field, which
      // makes the Task impossible to start over a value the reader cannot see.
      const options = await queryClient.ensureQueryData({
        queryKey: queryKeys.route(client.scopeKey, 'CORE-15', {}, {}),
        queryFn: async () => client.request<ConfigOptions>({ route: requireRoute('CORE-15') })
      })
      const resolved = resolveModelPreference(preferences, options.data.models)
      // Forgotten, not just skipped: leaving it stored would fail the next Session the same way, and the
      // composer would keep showing a model this backend cannot serve.
      if (resolved.discarded) {
        setPreferences({ modelReference: resolved.modelReference, modelReasoningEffort: resolved.modelReasoningEffort })
      }
      const response = await client.request<{ readonly session: SessionSummary }>({
        route: requireRoute('SES-02'),
        path: { task_id: taskId },
        body: {
          title: dedupeName(NEW_SESSION_TITLE, sessions.map((session) => session.title)),
          ...(resolved.modelReference === null ? {} : { model_reference: resolved.modelReference }),
          ...(resolved.modelReasoningEffort === null ? {} : { model_reasoning_effort: resolved.modelReasoningEffort })
        },
        idempotencyKey: crypto.randomUUID()
      })
      return response.data.session
    },
    onSuccess: session => {
      void queryClient.invalidateQueries()
      onCreated(session)
    }
  })
}
