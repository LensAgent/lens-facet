import type { RunSummary } from '@lens/contracts-types'
import { describe, expect, it } from 'vitest'
import { latestRun, newestRuns } from './run-history.js'

function run(runId: string, createdAt: string): RunSummary {
  return {
    run_id: runId,
    session_id: 'session-1',
    agent_session_id: 'agent-session-1',
    retry_of_run_id: null,
    initial_step_pending: false,
    tool_continuation_pending: false,
    state: 'TERMINAL',
    outcome: 'success',
    status: 'COMPLETED',
    created_at: createdAt,
    started_at: createdAt,
    ended_at: createdAt,
    error_code: null,
    revision: 1
  }
}

describe('Run history ordering', () => {
  it('selects the latest Run without depending on API collection order', () => {
    const failed = run('run-failed', '2026-08-29T21:18:49.928Z')
    const retry = run('run-retry', '2026-08-29T21:52:27.700Z')
    expect(latestRun([failed, retry])?.run_id).toBe('run-retry')
    expect(newestRuns([failed, retry]).map((item) => item.run_id)).toEqual(['run-retry', 'run-failed'])
  })
})
