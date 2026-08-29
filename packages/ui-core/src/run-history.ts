import type { RunSummary } from '@lens/contracts-types'

export function newestRuns(runs: readonly RunSummary[]): readonly RunSummary[] {
  return [...runs].sort((left, right) =>
    right.created_at.localeCompare(left.created_at) || right.run_id.localeCompare(left.run_id)
  )
}

export function latestRun(runs: readonly RunSummary[]): RunSummary | null {
  return newestRuns(runs)[0] ?? null
}
