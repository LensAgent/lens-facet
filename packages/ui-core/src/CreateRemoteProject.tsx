import { ROUTE_BY_ID, normalizeError, type LensApiClient } from '@lens/api-client'
import type { ProjectSummary } from '@lens/contracts-types'
import { Alert, Button, Group, Modal, NativeSelect, Stack, Text, TextInput, ThemeIcon } from '@mantine/core'
import { FolderOpen, Monitor, Server } from 'lucide-react'
import { deriveFolderName } from './folder-naming.js'
import { useMutation, useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { ErrorDetail } from './RouteRunner.js'

export interface ExecutorSummary {
  readonly executor_id: string
  readonly name: string
  readonly is_local: boolean
  readonly default_workspace_path: string | null
}

export function useExecutors(client: LensApiClient) {
  return useQuery({ queryKey: ['executors', client.scopeKey], queryFn: () => client.request<{ readonly items: readonly ExecutorSummary[] }>({ route: ROUTE_BY_ID.get('EXEC-01')! }) })
}

export function WorkspaceAccessError({ error, isLocal }: { readonly error: unknown; readonly isLocal: boolean }) {
  const normalized = normalizeError(error)
  if (normalized.code !== 'EXECUTOR_ACCESS_DENIED') return <ErrorDetail error={normalized} />
  return <Alert color="orange" radius="md" title={isLocal ? 'Folder access needs authorization' : 'Server folder access needs authorization'}>
    <Stack gap="xs">
      <Text size="sm">{isLocal ? 'The local Executor denied access. Selecting a folder does not grant Lens permission to use it.' : 'The selected Executor denied access. Adding a Workspace does not grant server folder permissions.'}</Text>
      <Text size="sm">{isLocal ? 'Ask the person managing this computer’s Executor to allow the folder. Check EXECUTOR_ALLOWED_PARENT_DIR and, if enabled, the directory policy for this Core. Restart Executor after changing its allowed parent, then try again.' : 'Ask the server administrator to approve this Core and grant the required directory permissions, or choose an already authorized folder.'}</Text>
      <Text size="xs" c="dimmed">No additional access has been granted. {normalized.correlationId ? `Reference: ${normalized.correlationId}` : ''}</Text>
    </Stack>
  </Alert>
}

export function CreateRemoteProject({ client, onClose, onCreated, workspaceProjectId, existingWorkspacePaths = [] }: {
  readonly client: LensApiClient
  readonly projects: readonly ProjectSummary[]
  readonly onClose: () => void
  readonly onCreated: (project: ProjectSummary) => void
  readonly workspaceProjectId?: string
  readonly existingWorkspacePaths?: readonly { readonly path: string; readonly executorId: string }[]
}) {
  const executors = useExecutors(client)
  const items = executors.data?.data.items ?? []
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const selected = items.find(item => item.executor_id === selectedId) ?? items.find(item => item.is_local) ?? items[0]
  const [pathOverride, setPathOverride] = useState<string | null>(null)
  const selectedPath = pathOverride ?? selected?.default_workspace_path ?? ''
  const [name, setName] = useState('')
  const chooseFolder = useMutation({
    mutationFn: () => client.request<{ cancelled: boolean; chosen_path: string }>({ route: ROUTE_BY_ID.get('PRJ-11')!, body: { executor_id: selected?.executor_id }, timeoutMs: 610_000 }),
    onSuccess: result => {
      if (result.data.cancelled) return
      setPathOverride(result.data.chosen_path)
      setName(current => current.trim() ? current : deriveFolderName(result.data.chosen_path))
    }
  })
  const create = useMutation({
    mutationFn: async () => {
      if (!selected) throw new Error('Select a configured Executor.')
      if (workspaceProjectId) {
        const normalize = (value: string) => value.replaceAll('\\', '/').replace(/\/$/u, '')
        if (existingWorkspacePaths.some(value => value.executorId === selected.executor_id && normalize(value.path) === normalize(selectedPath.trim()))) throw new Error('This directory is already a Workspace in this Project.')
        await client.request({ route: ROUTE_BY_ID.get('WSP-02')!, path: { project_id: workspaceProjectId }, body: {
          name: name.trim(), paths: [selectedPath.trim()], executor_id: selected.executor_id, is_default: false, create_if_missing: false
        } })
        return null
      }
      return client.request<ProjectSummary>({ route: ROUTE_BY_ID.get('PRJ-02')!, body: {
        name: name.trim(), workspace_paths: [selectedPath.trim()], executor_id: selected.executor_id, create_if_missing: false
      } })
    },
    onSuccess: result => { if (result) onCreated(result.data); else onClose() }
  })
  return <Modal opened onClose={onClose} title={<Group gap="sm"><ThemeIcon variant="light" size="lg" radius="md"><FolderOpen size={19} /></ThemeIcon><Text fw={600} size="lg">{workspaceProjectId ? 'Add Workspace' : 'New Project'}</Text></Group>} size="lg" radius="lg" padding="xl" centered closeOnClickOutside={!chooseFolder.isPending}>
    <Stack gap="lg">
      <NativeSelect label="Executor" value={selected?.executor_id ?? ''} disabled={create.isPending || chooseFolder.isPending} data={items.map(item => ({ value: item.executor_id, label: item.name }))} onChange={event => { setSelectedId(event.currentTarget.value); setPathOverride(null); create.reset(); chooseFolder.reset() }} />
      <Alert variant="light" color="blue" radius="md" icon={selected?.is_local ? <Monitor size={18} /> : <Server size={18} />}>
        {selected?.is_local ? 'Choose a folder, then approve access in the system confirmation. Lens can list, read, search, create and edit files in the approved folder and its subfolders.' : 'Enter an absolute path on this server. Access is controlled by its directory permissions.'}
      </Alert>
      {executors.isPending && <p>Loading Executors…</p>}
      {executors.error && <ErrorDetail error={normalizeError(executors.error)} />}
      <Stack gap="xs">
        <TextInput label="Folder path" description={selected?.is_local ? 'Select a folder below, or enter an absolute path.' : 'Remote folders must be entered manually.'} placeholder={selected?.is_local ? 'Choose a folder on this computer' : '/shared/contracts or D:\\Shared\\Contracts'} value={selectedPath} disabled={create.isPending || chooseFolder.isPending} onChange={event => setPathOverride(event.currentTarget.value)} styles={{ input: { fontFamily: 'monospace' } }} />
        {selected?.is_local && <Group><Button variant="default" leftSection={<FolderOpen size={16} />} loading={chooseFolder.isPending} disabled={create.isPending} onClick={() => chooseFolder.mutate()}>Choose folder…</Button></Group>}
        {chooseFolder.isPending && <Text size="sm" c="dimmed" role="status">Waiting for the system folder picker. Select a folder or cancel in the desktop dialog.</Text>}
      </Stack>
      {chooseFolder.error && <WorkspaceAccessError error={chooseFolder.error} isLocal={selected?.is_local === true} />}
      <TextInput label={workspaceProjectId ? 'Workspace name' : 'Project name'} placeholder="e.g. Procurement contracts" value={name} disabled={create.isPending} onChange={event => setName(event.currentTarget.value)} />
      <Group justify="flex-end" pt="md" style={{ borderTop: '1px solid var(--mantine-color-default-border)' }}>
        <Button variant="subtle" onClick={onClose} disabled={create.isPending || chooseFolder.isPending}>Cancel</Button>
        <Button loading={create.isPending} disabled={chooseFolder.isPending || !selected || !name.trim() || !selectedPath.trim()} onClick={() => create.mutate()}>{workspaceProjectId ? 'Add Workspace' : 'Create Project'}</Button>
      </Group>
      {create.error && <WorkspaceAccessError error={create.error} isLocal={selected?.is_local === true} />}
    </Stack>
  </Modal>
}
