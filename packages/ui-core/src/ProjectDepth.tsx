import { LensApiError, type LensApiClient } from '@lens/api-client'
import type { ProjectDetail, ProjectSummary } from '@lens/contracts-types'
import { queryKeys } from '@lens/domain'
import { Button, NumberInput } from '@mantine/core'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Save } from 'lucide-react'
import { useState } from 'react'
import { normalizeError, requireRoute } from './OperationsPrimitives.js'
import { ErrorDetail } from './RouteRunner.js'

export function ProjectDepth({ client, projectId }: { readonly client: LensApiClient; readonly projectId: string }) {
  const queryClient = useQueryClient()
  const key = queryKeys.route(client.scopeKey, 'PRJ-03', { project_id: projectId }, {})
  const [draft, setDraft] = useState<{ readonly value: number | string; readonly revision: number; readonly name: string } | null>(null)
  const query = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => client.request<ProjectDetail>({ route: requireRoute('PRJ-03'), path: { project_id: projectId }, signal }),
    meta: { readRoute: `/api/v1/projects/${projectId}` }
  })
  const save = useMutation({
    mutationFn: (change: { readonly value: number; readonly revision: number; readonly name: string }) => client.request<ProjectSummary>({
      route: requireRoute('PRJ-04'), path: { project_id: projectId },
      body: { name: change.name, expected_revision: change.revision, max_subagent_depth: change.value }
    }),
    onSuccess: () => { setDraft(null); void queryClient.invalidateQueries() }
  })
  const project = query.data?.data.project
  if (project === undefined) return <section className="project-skills"><h3>Subagent depth</h3>
    {query.error === null ? <p>Loading project settings...</p> : <><ErrorDetail error={normalizeError(query.error)} />
      <Button size="compact-sm" variant="default" onClick={() => void query.refetch()}>Retry</Button></>}
  </section>
  if (project.max_subagent_depth === undefined) return <section className="project-skills"><h3>Subagent depth</h3>
    <p>The connected Core does not support this setting. Update Core to a matching version.</p>
  </section>
  const value = draft?.value ?? project.max_subagent_depth
  const valid = typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
  const conflict = save.error instanceof LensApiError && save.error.code === 'REVISION_CONFLICT'
  return <section className="project-skills">
    <h3>Subagent depth</h3>
    <NumberInput label="Maximum depth" description="Root Agents have depth 0. Existing Agents remain when the limit is lowered."
      min={0} max={Number.MAX_SAFE_INTEGER} allowDecimal={false} value={value} disabled={save.isPending}
      onChange={next => setDraft(current => ({ value: next, revision: current?.revision ?? project.revision, name: current?.name ?? project.name }))} />
    {save.error !== null && <ErrorDetail error={normalizeError(save.error)} />}
    {conflict && <Button size="compact-sm" variant="default" onClick={() => { void query.refetch().then(result => {
      if (result.data !== undefined) { setDraft(null); save.reset() }
    }) }}>Reload and discard changes</Button>}
    <Button size="compact-sm" leftSection={<Save size={14} />} loading={save.isPending}
      disabled={!valid || value === project.max_subagent_depth || conflict}
      onClick={() => { if (draft !== null && typeof draft.value === 'number' && valid) save.mutate({ ...draft, value: draft.value }) }}>Save depth</Button>
  </section>
}
