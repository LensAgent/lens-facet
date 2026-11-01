import { LensApiError, ROUTE_BY_ID, type LensApiClient } from '@lens/api-client'
import type { GitWorktree, GitWorktreeStatus, Page, ProjectSummary } from '@lens/contracts-types'
import { queryKeys } from '@lens/domain'
import { Alert, Button, Code, Group, Stack, Text, TextInput, UnstyledButton } from '@mantine/core'
import { useMutation, useQuery } from '@tanstack/react-query'
import { FolderOpen, RefreshCw } from 'lucide-react'
import { useRef, useState } from 'react'
import { normalizeError } from './OperationsPrimitives.js'
import { ErrorDetail } from './RouteRunner.js'

export function RegisteredWorktrees({ client, projectId, onProjectCreated }: {
  readonly client: LensApiClient
  readonly projectId: string
  readonly onProjectCreated: (projectId: string) => void
}) {
  const [cursors, setCursors] = useState<readonly (string | null)[]>([null])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [name, setName] = useState('')
  const submitting = useRef(false)
  const cursor = cursors.at(-1) ?? null
  const query = { limit: 100, ...(cursor === null ? {} : { cursor }) }
  const list = useQuery({
    queryKey: queryKeys.route(client.scopeKey, 'WT-01', { project_id: projectId }, query),
    queryFn: ({ signal }) => client.request<Page<GitWorktree>>({ route: ROUTE_BY_ID.get('WT-01')!, path: { project_id: projectId }, query, signal })
  })
  const selected = list.data?.data.items.find(item => item.call_id === selectedId)
  const status = useQuery({
    queryKey: queryKeys.route(client.scopeKey, 'WT-03', { project_id: projectId, call_id: selectedId ?? '' }, {}),
    queryFn: ({ signal }) => client.request<GitWorktreeStatus>({ route: ROUTE_BY_ID.get('WT-03')!,
      path: { project_id: projectId, call_id: selectedId ?? '' }, signal }),
    enabled: selected !== undefined && selected.state === 'created',
    refetchOnWindowFocus: false,
    retry: false
  })
  const create = useMutation({
    mutationFn: async () => {
      if (selected === undefined) throw new Error('Select a Worktree.')
      const response = await client.request<ProjectSummary>({ route: ROUTE_BY_ID.get('PRJ-02')!, body: {
        name: name.trim(), workspace_paths: [selected.path], executor_id: selected.executor_id,
        create_if_missing: false, worktree_call_id: selected.call_id
      } })
      if (typeof response.data.project_id !== 'string' || response.data.project_id.length === 0) {
        throw new LensApiError({ code: 'CLIENT_RESPONSE_INVALID', message: 'The created Project was not identified.' })
      }
      return response.data
    },
    onSuccess: project => onProjectCreated(project.project_id),
    onError: () => { void list.refetch() },
    onSettled: () => { submitting.current = false }
  })
  const submit = (): void => {
    if (submitting.current) return
    submitting.current = true
    create.mutate()
  }

  return <Stack gap="xs" mt="md">
    <Group justify="space-between"><Text fw={600}>Registered Worktrees</Text>
      <Button size="compact-xs" variant="subtle" leftSection={<RefreshCw size={13} />} onClick={() => void list.refetch()}>Refresh</Button></Group>
    {list.isPending && <Text size="sm">Loading Worktrees...</Text>}
    {list.error !== null && <ErrorDetail error={normalizeError(list.error)} />}
    {list.data?.data.items.length === 0 && <Text size="sm" c="dimmed">No registered Worktrees.</Text>}
    <div className="workspace-manager__items">
      {list.data?.data.items.map(item => <UnstyledButton key={item.call_id}
        className={'workspace-manager__item' + (item.call_id === selectedId ? ' is-selected' : '')}
        onClick={() => { setSelectedId(item.call_id); setName(''); create.reset() }}>
        <span><strong>{item.branch}</strong><Text component="span" size="xs" c="dimmed" style={{ display: 'block', overflowWrap: 'anywhere' }}>{item.path}</Text></span>
        <Text size="xs">{item.state}</Text>
      </UnstyledButton>)}
    </div>
    {(cursors.length > 1 || list.data?.data.next_cursor != null) && <Group>
      <Button size="compact-xs" variant="default" disabled={cursors.length === 1} onClick={() => { setCursors(current => current.slice(0, -1)); setSelectedId(null) }}>Previous</Button>
      <Button size="compact-xs" variant="default" disabled={list.data?.data.next_cursor == null} onClick={() => {
        const next = list.data?.data.next_cursor
        if (next != null) { setCursors(current => [...current, next]); setSelectedId(null) }
      }}>Next</Button>
    </Group>}
    {selected !== undefined && <Stack gap="xs">
      <Text size="sm">Base commit: <Code>{selected.base_commit}</Code></Text>
      {status.isFetching && <Text size="sm" role="status">Checking Git status...</Text>}
      {status.error !== null && <ErrorDetail error={normalizeError(status.error)} />}
      {status.data !== undefined && <>
        <Text size="sm">{status.data.data.detached ? 'Detached HEAD' : 'Branch: ' + status.data.data.branch}</Text>
        <Text size="sm">HEAD: <Code>{status.data.data.commit}</Code></Text>
        <Text size="sm">{status.data.data.has_changes ? 'Changes or ignored files present' : 'Clean'}{status.data.data.locked ? ' | Locked' : ''}</Text>
      </>}
      {selected.state === 'created' && <Group><Button size="compact-xs" variant="default" leftSection={<RefreshCw size={13} />}
        loading={status.isFetching} onClick={() => void status.refetch()}>Refresh Git status</Button></Group>}
      {selected.derived_project_id !== null && <Group><Button size="compact-sm" variant="default" leftSection={<FolderOpen size={14} />}
        onClick={() => onProjectCreated(selected.derived_project_id!)}>Open Project</Button></Group>}
      {selected.derived_project_id === null && selected.state === 'created' && <>
        <TextInput label="Derived Project name" value={name} onChange={event => setName(event.currentTarget.value)} disabled={create.isPending} />
        <Group><Button size="compact-sm" onClick={submit} loading={create.isPending} disabled={!name.trim()}>Create and open Project</Button></Group>
        {create.error !== null && <><ErrorDetail error={normalizeError(create.error)} />
          <Alert color="yellow">Check the registered Project link before retrying.</Alert></>}
      </>}
    </Stack>}
  </Stack>
}
