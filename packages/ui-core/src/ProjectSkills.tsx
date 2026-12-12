import { requireRoute, LensApiError, type LensApiClient } from '@lens/api-client'
import { normalizeError } from './operation-errors.js'
import type { ProjectSkillSettings, ProjectSkillSource } from '@lens/contracts-types'
import { queryKeys } from '@lens/domain'
import { Button, Checkbox } from '@mantine/core'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Save } from 'lucide-react'
import { useState } from 'react'
import { ErrorDetail } from './RouteRunner.js'
import { message, useMessages } from './messages.js'

export function ProjectSkills({ client, projectId }: { readonly client: LensApiClient; readonly projectId: string }) {
  const t = useMessages()
  const queryClient = useQueryClient()
  const key = queryKeys.route(client.scopeKey, 'PRJ-12', { project_id: projectId }, {})
  const [draft, setDraft] = useState<{ readonly disabled: readonly string[]; readonly revision: number } | null>(null)
  const query = useQuery({
    queryKey: key,
    queryFn: async ({ signal }) => parseSkills((await client.request<unknown>({ route: requireRoute('PRJ-12'),
      path: { project_id: projectId }, signal })).data),
    meta: { readRoute: `/api/v1/projects/${projectId}/skills` }
  })
  const save = useMutation({
    mutationFn: async (change: { readonly disabled: readonly string[]; readonly revision: number }) => parseSkills((await client.request<unknown>({ route: requireRoute('PRJ-13'),
      path: { project_id: projectId }, body: { disabled_skill_ids: change.disabled, expected_project_revision: change.revision } })).data),
    onSuccess: data => { queryClient.setQueryData(key, data); setDraft(null) }
  })
  if (query.data === undefined) return <section className="project-skills"><h3>Project Skills</h3>
    {query.error === null ? <p>Loading Skills...</p> : <>{query.error instanceof LensApiError && query.error.code === 'ROUTE_NOT_FOUND'
      ? <p>The connected Core does not support Project Skill settings. Update Core to a matching version.</p>
      : <ErrorDetail error={normalizeError(query.error)} />}
      <Button size="compact-sm" variant="default" onClick={() => void query.refetch()}>Retry</Button></>}
  </section>

  const disabled = draft?.disabled ?? query.data.disabled_skill_ids
  const unshared = query.data.unshared_executors ?? []
  const skills = new Map(query.data.skills.map(skill => [skill.capability_id, skill]))
  const discovered = new Set(skills.keys())
  for (const id of [...query.data.disabled_skill_ids, ...disabled]) if (!skills.has(id)) skills.set(id, { capability_id: id, name: id, description: '' })
  const changed = JSON.stringify([...disabled].sort()) !== JSON.stringify([...query.data.disabled_skill_ids].sort())
  const conflict = save.error instanceof LensApiError && save.error.code === 'REVISION_CONFLICT'
  return <section className="project-skills">
    <h3>Project Skills</h3>
    {unshared.length > 0 && <p role="status">{message(t.unsharedSkills, { executors: unshared.join(', ') })}</p>}
    {query.data.discovery_available === false && unshared.length === 0 && <p role="status">{t.unavailableSkills}</p>}
    {(query.data.issues?.length ?? 0) > 0 && <ul className="project-skills__issues">
      {query.data.issues?.map((issue, index) => <li key={index}>
        {issue.code === 'skill_conflict'
          ? `${issue.capability_id ?? 'Skill'}: ${sourceLabel(issue.source)} conflicts with the selected ${issue.selected_source === undefined ? 'source' : sourceLabel(issue.selected_source)}.`
          : `${sourceLabel(issue.source)}: ${issue.reason === 'unreadable' ? 'cannot be read' : 'invalid Skill metadata'}${issue.retained === true ? '; using the previous version' : '; no previous version is available'}.`}
      </li>)}
    </ul>}
    {skills.size === 0 ? query.data.discovery_available !== false && <p>{t.emptySkills}</p> : <div className="project-skills__list">
      {[...skills.values()].sort((left, right) => left.capability_id.localeCompare(right.capability_id)).map(skill => <div key={skill.capability_id}>
        <Checkbox label={skill.name} checked={!disabled.includes(skill.capability_id)} disabled={save.isPending}
          onChange={event => {
            const enabled = event.currentTarget.checked
            setDraft(current => {
              const next = new Set(current?.disabled ?? query.data.disabled_skill_ids)
              if (enabled) next.delete(skill.capability_id); else next.add(skill.capability_id)
              return { disabled: [...next].sort(), revision: current?.revision ?? query.data.project_revision }
            })
          }} />
        <small>{skill.capability_id}{skill.source === undefined ? '' : ` · ${sourceLabel(skill.source)}`}{!discovered.has(skill.capability_id) ? ' · Unavailable in current Workspaces' : skill.description ? ` · ${skill.description}` : ''}</small>
        {typeof skill.outdated_agents === 'number' && skill.outdated_agents > 0 && <small>Older loaded instructions: {skill.outdated_agents} {skill.outdated_agents === 1 ? 'Agent' : 'Agents'}</small>}
      </div>)}
    </div>}
    {save.error !== null && <ErrorDetail error={normalizeError(save.error)} />}
    {conflict && <Button size="compact-sm" variant="default" onClick={() => { void query.refetch().then(result => {
      if (result.data !== undefined) { setDraft(null); save.reset() }
    }) }}>Reload and discard changes</Button>}
    <Button size="compact-sm" leftSection={<Save size={14} />} loading={save.isPending} disabled={!changed || conflict}
      onClick={() => { if (draft !== null) save.mutate(draft) }}>Save Skills</Button>
  </section>
}

function parseSkills(value: unknown): ProjectSkillSettings {
  if (!record(value) || typeof value.project_revision !== 'number' || !Number.isSafeInteger(value.project_revision) || value.project_revision < 0
    || !Array.isArray(value.disabled_skill_ids) || !value.disabled_skill_ids.every(id => typeof id === 'string')
    || !Array.isArray(value.skills) || !value.skills.every(skill => record(skill) && typeof skill.capability_id === 'string'
      && typeof skill.name === 'string' && typeof skill.description === 'string' && (skill.source === undefined || source(skill.source))
      && (skill.outdated_agents === undefined || typeof skill.outdated_agents === 'number' && Number.isSafeInteger(skill.outdated_agents) && skill.outdated_agents >= 0))
    || value.discovery_available !== undefined && typeof value.discovery_available !== 'boolean'
    || value.unshared_executors !== undefined && (!Array.isArray(value.unshared_executors) || !value.unshared_executors.every(id => typeof id === 'string'))
    || value.issues !== undefined && (!Array.isArray(value.issues) || !value.issues.every(issue => record(issue) && typeof issue.code === 'string'
      && source(issue.source) && (issue.selected_source === undefined || source(issue.selected_source))))) {
    throw new LensApiError({ code: 'CLIENT_RESPONSE_INVALID', message: 'Project Skill settings are incomplete.' })
  }
  return value as unknown as ProjectSkillSettings
}

function source(value: unknown): value is ProjectSkillSource {
  return record(value) && typeof value.workspace_index === 'number' && Number.isSafeInteger(value.workspace_index)
    && value.workspace_index > 0 && typeof value.path === 'string'
}
function sourceLabel(value: ProjectSkillSource): string { return `Workspace path ${value.workspace_index}: ${value.path}` }

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
