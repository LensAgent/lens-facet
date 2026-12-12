import { pairingGuidance } from '@lens/api-client'
import type { RunSummary } from '@lens/contracts-types'
import { navigation } from '@lens/domain'
import { Button } from '@mantine/core'
import { Settings2 } from 'lucide-react'
import { useMessages } from './messages.js'

export function canRetryRun(run: RunSummary | null): boolean {
  return run?.status === 'FAILED' && (run.retryable ?? run.error_code === 'COMPACTION_FAILED')
}

/** Recovery guidance for errors whose next action is known from the current contracts. */
export function RecoveryGuidance({ code }: { readonly code: string | null | undefined }) {
  const t = useMessages()
  if (code === null || code === undefined) return null
  if (code === 'POLICY_DENIED') return <div className="recovery-guidance">
    <span>{t.policyBlocked}</span>
    <Button size="compact-xs" variant="subtle" leftSection={<Settings2 size={14} />} onClick={() => navigation().go('settings-policy')}>{t.policySettings}</Button>
  </div>
  if (code === 'REVISION_CONFLICT' || code === 'CONFIG_CONFLICT' || code === 'FORK_SOURCE_CHANGED') {
    return <p>Refresh the source object, review the new revision, and confirm before resubmitting.</p>
  }
  if (['MODEL_NOT_FOUND', 'MODEL_REFERENCE_INVALID', 'MODEL_CREDENTIAL_MISSING', 'MODEL_STREAM_FAILED', 'MODEL_EFFORT_UNSUPPORTED'].includes(code)) {
    return <div className="recovery-guidance"><span>Review the model, provider and credentials before retrying.</span>
      <Button size="compact-xs" variant="subtle" onClick={() => navigation().go('settings-models')}>Model settings</Button>
    </div>
  }
  if (['EXECUTOR_PAIR_PENDING', 'EXECUTOR_PAIR_RECOVERY_REQUIRED', 'EXECUTOR_PAIR_REVOKED'].includes(code)) {
    return <p>Check the Executor device in Launcher. Revoked or lost credentials require explicit recovery before reconnecting.</p>
  }
  if (['EXECUTOR_NOT_CONFIGURED', 'LOCAL_EXECUTOR_NOT_CONFIGURED', 'EXECUTOR_STATE_CHANGED', 'AUTHORIZATION_UNAVAILABLE'].includes(code)) {
    return <p>Check the Executor connection and status in Launcher before retrying.</p>
  }
  if (code === 'CALL_REJECTED') return <p>The approval was declined. Review it before starting a new request.</p>
  if (['AUTHORIZATION_REVOKED', 'AUTHORIZATION_CHANGED', 'AUTHORITY_REQUIRED', 'PERMISSION_DENIED', 'CALL_POLICY_CHANGED'].includes(code)) {
    return <p>Review the device permissions and the applicable policy before starting new work.</p>
  }
  const pairing = pairingGuidance(code)
  return pairing === null ? null : <p>{pairing.detail}</p>
}
