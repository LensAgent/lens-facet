import type { LensApiClient } from '@lens/api-client'
import type { SessionCreateResponse } from '@lens/contracts-types'
import { Alert, Button } from '@mantine/core'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { RotateCcw } from 'lucide-react'
import { setDraft, NEW_SESSION_DRAFT_KEY } from './draft-store.js'
import { normalizeError, requireRoute } from './OperationsPrimitives.js'
import { ErrorDetail } from './RouteRunner.js'
import { sessionRecoveryStore } from './session-create.js'

export function SessionRecoveryNotice({
  client,
  onRecovered,
  taskId
}: {
  readonly client: LensApiClient
  readonly onRecovered: (projectId: string, taskId: string, sessionId: string) => void
  readonly taskId: string
}) {
  const queryClient = useQueryClient()
  const recovery = sessionRecoveryStore.get(taskId)
  const retry = useMutation({
    mutationFn: async () => {
      if (recovery === null) throw new Error('The Session recovery request is unavailable.')
      return client.request<SessionCreateResponse>({
        route: requireRoute('SES-02'),
        path: { task_id: recovery.taskId },
        body: recovery.body,
        idempotencyKey: recovery.idempotencyKey
      })
    },
    onSuccess: (response) => {
      if (recovery === null) return
      sessionRecoveryStore.clear(recovery.taskId)
      setDraft(NEW_SESSION_DRAFT_KEY, '')
      void queryClient.invalidateQueries()
      onRecovered(recovery.projectId, recovery.taskId, response.data.session.session_id)
    }
  })

  if (recovery === null) return null
  return (
    <div className="session-recovery-notice">
      <Alert color="yellow">The Task was created, but its Session request did not complete.</Alert>
      <Button
        disabled={retry.isPending}
        leftSection={<RotateCcw size={14} />}
        loading={retry.isPending}
        onClick={() => retry.mutate()}
        variant="light"
      >
        Retry Session
      </Button>
      {retry.error !== null && <ErrorDetail error={normalizeError(retry.error)} />}
    </div>
  )
}
