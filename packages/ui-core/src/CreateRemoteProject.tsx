import { ROUTE_BY_ID, normalizeError, type LensApiClient } from '@lens/api-client'
import type { ProjectSummary } from '@lens/contracts-types'
import { Button, Modal, SegmentedControl, Stack, TextInput } from '@mantine/core'
import { useMutation, useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { ErrorDetail } from './RouteRunner.js'
import { dedupeName, deriveFolderName } from './folder-naming.js'

interface FolderPage {
  readonly allowed_parent_dir: string
  readonly relative_path: string
  readonly entries: readonly { readonly name: string; readonly is_directory: boolean }[]
}

export function CreateRemoteProject({ client, projects, onClose, onCreated, workspaceProjectId, existingWorkspacePaths = [] }: {
  readonly client: LensApiClient
  readonly projects: readonly ProjectSummary[]
  readonly onClose: () => void
  readonly onCreated: (project: ProjectSummary) => void
  readonly workspaceProjectId?: string
  readonly existingWorkspacePaths?: readonly { readonly path: string; readonly executorId: string }[]
}) {
  const [path, setPath] = useState('.')
  const [executorId, setExecutorId] = useState('local')
  const [selectedPath, setSelectedPath] = useState('')
  const [name, setName] = useState('')
  const browse = useQuery({
    queryKey: ['remote-project-folders', client.scopeKey, executorId, path],
    queryFn: () => client.request<FolderPage>({ route: ROUTE_BY_ID.get('PRJ-09')!, query: { path, executor_id: executorId } })
  })
  const create = useMutation({
    mutationFn: async () => {
      if (workspaceProjectId) {
        const normalize = (value: string) => value.replaceAll('\\', '/').replace(/\/$/u, '')
        if (existingWorkspacePaths.some(value => value.executorId === executorId && normalize(value.path) === normalize(selectedPath.trim()))) throw new Error('This directory is already a Workspace in this Project.')
        await client.request({ route: ROUTE_BY_ID.get('WSP-02')!, path: { project_id: workspaceProjectId }, body: {
          name: name.trim(), paths: [selectedPath.trim()], executor_id: executorId, is_default: false, create_if_missing: false
        } })
        return null
      }
      return client.request<ProjectSummary>({ route: ROUTE_BY_ID.get('PRJ-02')!, body: {
        name: name.trim(), workspace_paths: [selectedPath.trim()], executor_id: executorId, create_if_missing: false
      } })
    },
    onSuccess: result => { if (result) onCreated(result.data); else onClose() }
  })
  const select = (target: string): void => {
    setSelectedPath(target)
    setName(dedupeName(deriveFolderName(target), projects.map(project => project.name)))
  }
  const page = browse.data?.data
  const absolute = (relative: string): string => page
    ? `${page.allowed_parent_dir.replace(/[\\/]$/u, '')}/${relative === '.' ? '' : relative}`
    : relative
  return <Modal opened onClose={onClose} title={workspaceProjectId ? 'Add Workspace' : 'New Project'} size="lg">
    <Stack>
      <SegmentedControl aria-label="Folder location" value={executorId} data={[{ label: 'Local · Skills & outputs', value: 'local' }, { label: 'Remote · source files', value: 'remote' }]} onChange={value => { setExecutorId(value); setPath('.'); setSelectedPath(''); setName(''); create.reset() }} />
      <p>Local means the computer running Core, not the browser device. Remote files stay on the server. Use a local Workspace for Skills and reports; attach remote Workspaces to the same Project for read-only retrieval.</p>
      <Button variant="subtle" onClick={() => setPath('.')}>Authorized directories</Button>
      {page && <>
        <code>{absolute(page.relative_path)}</code>
        <Button variant="light" onClick={() => select(absolute(page.relative_path))}>Use this directory</Button>
        {page.entries.filter(entry => entry.is_directory).map(entry => {
          const child = [page.relative_path, entry.name].filter(Boolean).join('/')
          return <Button key={entry.name} variant="subtle" onClick={() => { select(absolute(child)); setPath(child) }}>{entry.name}</Button>
        })}
        {page.entries.length === 0 && <p>No subdirectories available.</p>}
      </>}
      {browse.isPending && <p>Loading server directories…</p>}
      {browse.error && <ErrorDetail error={normalizeError(browse.error)} />}
      <TextInput label={executorId === 'local' ? 'Local directory (Core computer)' : 'Remote server directory'} value={selectedPath} onChange={event => setSelectedPath(event.currentTarget.value)} />
      <TextInput label={workspaceProjectId ? 'Workspace name' : 'Project name'} value={name} onChange={event => setName(event.currentTarget.value)} />
      <Button loading={create.isPending} disabled={!name.trim() || !selectedPath.trim()} onClick={() => create.mutate()}>{workspaceProjectId ? 'Add Workspace' : 'Create Project'}</Button>
      {create.error && <ErrorDetail error={normalizeError(create.error)} />}
    </Stack>
  </Modal>
}
