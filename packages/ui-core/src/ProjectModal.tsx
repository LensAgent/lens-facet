import { LensApiError, ROUTE_BY_ID, type LensApiClient } from '@lens/api-client'
import type { ProjectBrowseResult, ProjectSummary, WorkspaceSummary } from '@lens/contracts-types'
import { ActionIcon, Alert, Badge, Button, Checkbox, Code, Group, Loader, Modal, NativeSelect, Stack, Tabs, TextInput, Textarea, Tooltip, UnstyledButton } from '@mantine/core'
import { useMediaQuery } from '@mantine/hooks'
import { Check, ChevronRight, FileText, Folder, FolderOpen, FolderPlus, FolderTree, Home, Pencil, Plus, Save, Search, Trash2, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useDirectCall } from './direct-call.js'
import { setPreferences, usePreferences } from './local-preferences.js'
import { EmptyState, LoadingState } from './presentation.js'
import { useProjectWorkspaces } from './project-list.js'
import { ResizableSplit } from './ResizableSplit.js'
import { ErrorDetail } from './RouteRunner.js'
import { deriveFolderName } from './folder-naming.js'

type ProjectTab = 'browse' | 'search' | 'workspaces'

export function ProjectCreateModal({
  client,
  onClose,
  onCreated
}: {
  readonly client: LensApiClient
  readonly onClose: () => void
  readonly onCreated: (project: ProjectSummary) => void
}) {
  const compact = useMediaQuery('(max-width: 35rem)', undefined, { getInitialValueInEffect: false })
  const queryClient = useQueryClient()
  const [name, setName] = useState('')
  const [currentPath, setCurrentPath] = useState('')
  const [pathsText, setPathsText] = useState('')
  const [createMissing, setCreateMissing] = useState(false)
  const [pickerStatus, setPickerStatus] = useState<string | null>(null)
  const browseQuery = useQuery({
    queryKey: ['project-create-browse', client.scopeKey, currentPath],
    queryFn: async ({ signal }) => client.request<ProjectBrowseResult>({
      route: requireProjectRoute('PRJ-09'),
      query: currentPath.length === 0 ? {} : { path: currentPath },
      signal
    })
  })
  const browse = browseQuery.data?.data
  const browseRelativePath = browse?.relative_path ?? ''
  const selectedPaths = parseWorkspacePaths(pathsText)
  const currentAbsolutePath = browse === undefined
    ? null
    : joinAllowedPath(browse.allowed_parent_dir, browse.relative_path)
  const segments = browse?.relative_path === undefined || browse.relative_path.length === 0
    ? []
    : browse.relative_path.split('/')

  const create = useMutation({
    mutationFn: async () => client.request<ProjectSummary>({
      route: requireProjectRoute('PRJ-02'),
      body: {
        name: name.trim(),
        workspace_paths: selectedPaths,
        create_if_missing: createMissing
      }
    }),
    onSuccess: (response) => {
      void queryClient.invalidateQueries()
      onCreated(response.data)
      onClose()
    }
  })

  const chooseNativeFolder = useMutation({
    mutationFn: async () => client.request<{ readonly cancelled: boolean; readonly chosen_path: string }>({
      route: requireProjectRoute('PRJ-11'),
      body: {},
      timeoutMs: 600000
    }),
    onSuccess: (response) => {
      if (response.data.cancelled) {
        setPickerStatus('No folder selected.')
        return
      }
      const chosenPath = response.data.chosen_path
      if (!selectedPaths.includes(chosenPath)) setPathsText([...selectedPaths, chosenPath].join('\n'))
      if (name.trim().length === 0) setName(deriveFolderName(chosenPath))
      setPickerStatus(`Selected ${chosenPath}`)
    }
  })

  const addCurrentFolder = (): void => {
    if (currentAbsolutePath === null || selectedPaths.includes(currentAbsolutePath)) return
    setPathsText([...selectedPaths, currentAbsolutePath].join('\n'))
  }

  return (
    <Modal
      centered
      classNames={{ content: compact ? 'facet-modal facet-modal--compact' : 'facet-modal', body: 'facet-modal__body' }}
      closeButtonProps={{ 'aria-label': 'Close new Project' }}
      fullScreen={compact}
      onClose={onClose}
      opened
      size="min(94vw, 64rem)"
      title="New Project"
    >
      <div className="project-create">
        <Stack className="project-create__form" gap="sm">
          <TextInput autoFocus disabled={create.isPending} label="Project name" value={name} onChange={(event) => setName(event.target.value)} />
          <Textarea
            description="One absolute operating-system folder path per line."
            disabled={create.isPending}
            label="Default Workspace folders"
            minRows={5}
            value={pathsText}
            onChange={(event) => setPathsText(event.target.value)}
          />
          <Button
            disabled={create.isPending}
            leftSection={<FolderOpen size={14} />}
            loading={chooseNativeFolder.isPending}
            onClick={() => {
              setPickerStatus(null)
              chooseNativeFolder.mutate()
            }}
            variant="default"
          >
            Choose on Core host
          </Button>
          {pickerStatus !== null && <Alert color="blue">{pickerStatus}</Alert>}
          {chooseNativeFolder.error !== null && <Alert color="red">{normalizeError(chooseNativeFolder.error).message}</Alert>}
          <Checkbox checked={createMissing} disabled={create.isPending} label="Create missing folders" onChange={(event) => setCreateMissing(event.currentTarget.checked)} />
          {create.error !== null && <Alert color="red">{normalizeError(create.error).message}</Alert>}
          <Group justify="flex-end">
            <Button disabled={create.isPending} onClick={onClose} variant="subtle">Cancel</Button>
            <Button
              disabled={name.trim().length === 0 || selectedPaths.length === 0}
              leftSection={<Plus size={14} />}
              loading={create.isPending}
              onClick={() => create.mutate()}
            >
              Create Project
            </Button>
          </Group>
        </Stack>

        <section className="project-create__browser" aria-label="Server folders">
          <div className="project-create__browser-header">
            <div>
              <strong>Server folders</strong>
              {browse !== undefined && <Code>{browse.allowed_parent_dir}</Code>}
            </div>
            <Button
              disabled={currentAbsolutePath === null || selectedPaths.includes(currentAbsolutePath)}
              leftSection={<Check size={14} />}
              onClick={addCurrentFolder}
              size="compact-sm"
              variant="light"
            >
              Add folder
            </Button>
          </div>
          <div className="project-create__breadcrumbs">
            <Tooltip label="Allowed parent">
              <ActionIcon aria-label="Allowed parent" onClick={() => setCurrentPath('')} size="sm"><Home size={14} /></ActionIcon>
            </Tooltip>
            {segments.map((segment, index) => (
              <span key={`${segment}:${index}`}>
                <ChevronRight size={13} />
                <Button onClick={() => setCurrentPath(segments.slice(0, index + 1).join('/'))} size="compact-xs" variant="subtle">{segment}</Button>
              </span>
            ))}
          </div>
          {browseQuery.isPending && <LoadingState>Loading folders...</LoadingState>}
          {browseQuery.error !== null && <ErrorDetail error={normalizeError(browseQuery.error)} />}
          {browse !== undefined && browse.entries.length === 0 && <EmptyState>No child folders.</EmptyState>}
          <ul className="project-create__folder-list">
            {(browse?.entries ?? []).map((entry) => (
              <li key={entry.name}>
                <UnstyledButton
                  className="project-create__folder"
                  onClick={() => setCurrentPath(browseRelativePath.length === 0 ? entry.name : `${browseRelativePath}/${entry.name}`)}
                  type="button"
                >
                  <Folder size={15} />
                  <span>{entry.name}</span>
                  <ChevronRight size={14} />
                </UnstyledButton>
              </li>
            ))}
          </ul>
          {selectedPaths.length > 0 && (
            <div className="project-create__selected">
              <strong>Selected folders</strong>
              {selectedPaths.map((path) => (
                <div key={path}>
                  <Code>{path}</Code>
                  <Tooltip label="Remove folder">
                    <ActionIcon aria-label={`Remove ${path}`} onClick={() => setPathsText(selectedPaths.filter((selected) => selected !== path).join('\n'))} size="sm" variant="subtle">
                      <X size={14} />
                    </ActionIcon>
                  </Tooltip>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </Modal>
  )
}

/**
 * "Open Project" (2026-08-21) — a real file browser/search/viewer, made possible
 * by the `lens-core` backend's Capability expansion (`glob`/`grep`/`read_file`, see
 * `docs/design/webui-chat-redesign-plan.md` §6.13). Earlier this session the user
 * asked for something like this and it was declined — at the time there was no
 * directory-listing Capability at all, only `project_file_read`/`_write` for an
 * already-known exact path. `glob` now fills that gap.
 *
 * File operations here are `CALL-02` Direct Calls, while Workspace metadata uses
 * the Project-scoped Workspace Routes. The Workspace is server-owned: its ordered
 * absolute folder paths define the default Agent execution environment. The local
 * preference below only remembers an absolute browser position inside one of those
 * roots so a multi-root Workspace remains unambiguous.
 * Tabs:
 * - Browse: real folder navigation (2026-08-21) — click a folder to descend, click a
 *   breadcrumb segment to jump back up, click a file to `read_file` it. There is no
 *   native OS "choose a directory" dialog here because a browser picker selects
 *   a path on the browser machine, not on the machine running `lens-core`. The
 *   browser is scoped to the active Workspace. Each folder
 *   level is derived client-side from a recursive `glob` result.
 * - Search: `grep` for a literal/regex across files, optionally scoped by a glob
 *   filter; click a match to jump straight to reading that file.
 *
 * This is read-only in v1 for existing files — no `write_file`/`edit_file` UI yet
 * (that's a much larger, separate feature: conflict handling, unsaved-changes
 * warnings, etc. — not asked for here). "New Folder" (2026-08-21) is the one
 * exception, and only because there's no other way to create an empty folder at
 * all: there is no `mkdir`-style Capability in the real backend. `write_file` does
 * recursively create parent directories as a side effect
 * (`mkdir(dirname(path), {recursive:true})` in `FileWriteAdapter`, verified live),
 * so "New Folder" actually writes a small placeholder file inside the new folder.
 * That placeholder is deliberately **not** named `.gitkeep` (the common git
 * convention) — verified live that a dot-prefixed file is invisible to `glob`'s
 * default (non-hidden) walk, which would make the just-created folder immediately
 * disappear from this same Browse tab. The placeholder here is a plain, visible
 * `placeholder.txt`.
 *
 * "Done" saves the selected-root browser position for this Workspace in local
 * preferences; it does not change the server-owned Workspace. That stored path can outlive the folder
 * (e.g. the backend container
 * gets recreated, wiping its ephemeral filesystem) — see `BrowseTab`'s
 * `CALL_ARGUMENTS_INVALID` recovery effect for what happens then.
 */
export function ProjectModal({
  client,
  onClose,
  projectId,
  projectName,
  workspaceId,
  onWorkspaceSelected,
  initialTab,
  startWorkspaceCreate = false
}: {
  readonly client: LensApiClient
  readonly onClose: () => void
  readonly projectId: string | null
  readonly projectName: string | null
  readonly workspaceId: string | null
  readonly onWorkspaceSelected: (workspaceId: string) => void
  readonly initialTab?: ProjectTab
  readonly startWorkspaceCreate?: boolean
}) {
  const preferences = usePreferences()
  const compact = useMediaQuery('(max-width: 35rem)', undefined, { getInitialValueInEffect: false })
  const workspacesQuery = useProjectWorkspaces(client, projectId)
  const workspaces = workspacesQuery.data?.data.items ?? []
  const selectedWorkspace = workspaces.find((workspace) => workspace.workspace_id === workspaceId) ?? null
  const browsePreferenceKey = projectId === null || workspaceId === null
    ? null
    : workspaceBrowsePreferenceKey(projectId, workspaceId)
  const storedBrowsePath = workspaceId === null || browsePreferenceKey === null
    ? ''
    : (preferences.workspaceBrowsePaths[browsePreferenceKey]
        ?? preferences.workspaceBrowsePaths[workspaceId]
        ?? '')
  const [tab, setTab] = useState<ProjectTab>(initialTab ?? (workspaceId === null ? 'workspaces' : 'browse'))
  const [selectedPath, setSelectedPath] = useState<string | null>(null)
  const [browserLocation, setBrowserLocation] = useState({
    projectId,
    workspaceId,
    path: storedBrowsePath
  })
  const savedBrowsePath = workspaceId === null
    ? ''
    : browserLocation.projectId === projectId && browserLocation.workspaceId === workspaceId
      ? browserLocation.path
      : storedBrowsePath
  const currentPath = resolveWorkspaceBrowsePath(savedBrowsePath, selectedWorkspace?.paths ?? [])

  const fileCall = useDirectCall(client, 'text')

  const openFile = (path: string): void => {
    if (workspaceId === null) return
    setSelectedPath(path)
    fileCall.mutate({ capabilityId: 'read_file', arguments: { path }, workspaceId })
  }

  const confirmScope = (): void => {
    if (workspaceId !== null && browsePreferenceKey !== null) {
      setPreferences({
        workspaceBrowsePaths: writeWorkspaceBrowsePreference(
          preferences.workspaceBrowsePaths,
          browsePreferenceKey,
          workspaceId,
          currentPath
        )
      })
    }
    onClose()
  }

  useEffect(() => {
    setSelectedPath(null)
    fileCall.reset()
    if (workspaceId === null) setTab('workspaces')
  }, [workspaceId])

  return (
    <Modal
      centered
      classNames={{ content: compact ? 'facet-modal facet-modal--project facet-modal--compact' : 'facet-modal facet-modal--project', body: 'facet-modal__body' }}
      closeButtonProps={{ 'aria-label': 'Close project' }}
      fullScreen={compact}
      onClose={onClose}
      opened
      size="min(94vw, 88rem)"
      title={projectName ?? 'Project'}
    >
        <ResizableSplit
          className={tab === 'workspaces' ? 'project-modal__body project-modal__body--single' : 'project-modal__body'}
          initialSize={320}
          maxSize={480}
          minSize={256}
          storageKey="project-browser"
        >
          <div className="project-modal__panel">
            <div className="project-modal__scope">
              <div>
                <span>Project</span>
                <strong>{projectName ?? 'No Project selected'}</strong>
              </div>
              <label>
                <span>Active Workspace</span>
                <NativeSelect
                  aria-label="Active Workspace"
                  disabled={projectId === null || workspacesQuery.isPending || workspaces.length === 0}
                  value={workspaceId ?? ''}
                  onChange={(event) => {
                    if (event.target.value.length > 0) onWorkspaceSelected(event.target.value)
                  }}
                >
                  {workspaces.length === 0 && <option value="">No Workspaces available</option>}
                  {workspaces.map((workspace) => (
                    <option key={workspace.workspace_id} value={workspace.workspace_id}>
                      {workspace.name}{workspace.is_default ? ' (default)' : ''}
                    </option>
                  ))}
                </NativeSelect>
              </label>
            </div>
            <Tabs onChange={(value) => value !== null && setTab(value as ProjectTab)} value={tab}>
              <Tabs.List>
                <Tabs.Tab disabled={workspaceId === null} leftSection={<FolderTree size={14} />} value="browse">Browse</Tabs.Tab>
                <Tabs.Tab disabled={workspaceId === null} leftSection={<Search size={14} />} value="search">Search</Tabs.Tab>
                <Tabs.Tab leftSection={<FolderTree size={14} />} value="workspaces">Workspaces</Tabs.Tab>
              </Tabs.List>
            </Tabs>
            {tab === 'browse' && projectId !== null && workspaceId !== null && (
              <BrowseTab
                key={`${projectId}:${workspaceId}:${selectedWorkspace?.revision ?? 0}`}
                browsePreferenceKey={workspaceBrowsePreferenceKey(projectId, workspaceId)}
                client={client}
                selectedPath={selectedPath}
                onOpenFile={openFile}
                currentPath={currentPath}
                onNavigate={(path) => setBrowserLocation({ projectId, workspaceId, path })}
                onConfirm={confirmScope}
                workspaceId={workspaceId}
                workspacePaths={selectedWorkspace?.paths ?? []}
              />
            )}
            {tab === 'search' && workspaceId !== null && <SearchTab key={workspaceId} client={client} onOpenFile={openFile} workspaceId={workspaceId} />}
            {tab === 'workspaces' && (
              <WorkspaceTab
                activeWorkspaceId={workspaceId}
                client={client}
                onWorkspaceSelected={onWorkspaceSelected}
                projectId={projectId}
                initialCreate={startWorkspaceCreate}
              />
            )}
          </div>
          <div className="project-modal__viewer" hidden={tab === 'workspaces'}>
            <FileViewer path={selectedPath} call={fileCall} />
          </div>
        </ResizableSplit>
    </Modal>
  )
}

function WorkspaceTab({
  activeWorkspaceId,
  client,
  onWorkspaceSelected,
  projectId,
  initialCreate
}: {
  readonly activeWorkspaceId: string | null
  readonly client: LensApiClient
  readonly onWorkspaceSelected: (workspaceId: string) => void
  readonly projectId: string | null
  readonly initialCreate: boolean
}) {
  const queryClient = useQueryClient()
  const workspacesQuery = useProjectWorkspaces(client, projectId)
  const workspaces = workspacesQuery.data?.data.items ?? []
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [editing, setEditing] = useState(initialCreate)
  const [name, setName] = useState('Workspace')
  const [pathsText, setPathsText] = useState('')
  const [createMissing, setCreateMissing] = useState(false)
  const [makeDefault, setMakeDefault] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [awaitingWorkspaceId, setAwaitingWorkspaceId] = useState<string | null>(null)

  const selected = workspaces.find((workspace) => workspace.workspace_id === selectedId) ?? null

  useEffect(() => {
    if (projectId === null) {
      setSelectedId(null)
      setEditing(false)
      setCreateMissing(false)
      setMakeDefault(false)
      setConfirmDelete(false)
      setAwaitingWorkspaceId(null)
      return
    }
    if (editing && selectedId === null) return
    if (awaitingWorkspaceId !== null && selectedId === awaitingWorkspaceId) {
      if (workspaces.some((workspace) => workspace.workspace_id === awaitingWorkspaceId)) {
        setAwaitingWorkspaceId(null)
      }
      return
    }
    if (selectedId !== null && workspaces.some((workspace) => workspace.workspace_id === selectedId)) return
    const next = workspaces.find((workspace) => workspace.workspace_id === activeWorkspaceId)
      ?? workspaces.find((workspace) => workspace.is_default)
      ?? workspaces[0]
    if (next === undefined) {
      setSelectedId(null)
      setEditing(false)
      setCreateMissing(false)
      setMakeDefault(false)
      setConfirmDelete(false)
      return
    }
    setSelectedId(next.workspace_id)
    setEditing(false)
    setCreateMissing(false)
    setMakeDefault(false)
    setConfirmDelete(false)
    setName(next.name)
    setPathsText(next.paths.join('\n'))
  }, [activeWorkspaceId, awaitingWorkspaceId, editing, projectId, selectedId, workspaces])

  const chooseWorkspace = (workspace: WorkspaceSummary): void => {
    setSelectedId(workspace.workspace_id)
    setEditing(false)
    setCreateMissing(false)
    setMakeDefault(false)
    setConfirmDelete(false)
    setAwaitingWorkspaceId(null)
    save.reset()
    remove.reset()
    setName(workspace.name)
    setPathsText(workspace.paths.join('\n'))
  }

  const startEdit = (): void => {
    if (selected === null) return
    setEditing(true)
    setConfirmDelete(false)
    setCreateMissing(false)
    setMakeDefault(false)
    setAwaitingWorkspaceId(null)
    save.reset()
    remove.reset()
    setName(selected.name)
    setPathsText(selected.paths.join('\n'))
  }

  const startCreate = (): void => {
    setSelectedId(null)
    setEditing(true)
    setConfirmDelete(false)
    save.reset()
    remove.reset()
    setName('Workspace')
    setPathsText('')
    setCreateMissing(false)
    setMakeDefault(false)
    setAwaitingWorkspaceId(null)
  }

  const cancelEdit = (): void => {
    const fallback = selected
      ?? workspaces.find((workspace) => workspace.workspace_id === activeWorkspaceId)
      ?? workspaces.find((workspace) => workspace.is_default)
      ?? workspaces[0]
      ?? null
    setSelectedId(fallback?.workspace_id ?? null)
    setEditing(false)
    setConfirmDelete(false)
    setCreateMissing(false)
    setMakeDefault(false)
    setAwaitingWorkspaceId(null)
    save.reset()
    remove.reset()
    setName(fallback?.name ?? 'Workspace')
    setPathsText(fallback?.paths.join('\n') ?? '')
  }

  const invalidate = (): void => {
    void queryClient.invalidateQueries()
  }

  const save = useMutation({
    mutationFn: async () => {
      if (projectId === null) throw new Error('No Project is selected.')
      const paths = parseWorkspacePaths(pathsText)
      if (selected === null) {
        return client.request<WorkspaceSummary>({
          route: requireProjectRoute('WSP-02'),
          path: { project_id: projectId },
          body: { name: name.trim(), paths, is_default: makeDefault, create_if_missing: createMissing }
        })
      }
      return client.request<WorkspaceSummary>({
        route: requireProjectRoute('WSP-04'),
        path: { project_id: projectId, workspace_id: selected.workspace_id },
        body: {
          name: name.trim(),
          paths,
          expected_revision: selected.revision,
          create_if_missing: createMissing
        }
      })
    },
    onSuccess: (response) => {
      if (selected === null) setAwaitingWorkspaceId(response.data.workspace_id)
      const shouldKeepActive = selected?.workspace_id === activeWorkspaceId
      setSelectedId(response.data.workspace_id)
      setName(response.data.name)
      setPathsText(response.data.paths.join('\n'))
      if (shouldKeepActive) onWorkspaceSelected(response.data.workspace_id)
      setEditing(false)
      setCreateMissing(false)
      setMakeDefault(false)
      setConfirmDelete(false)
      invalidate()
    }
  })

  const remove = useMutation({
    mutationFn: async () => {
      if (projectId === null || selected === null) throw new Error('No Workspace is selected.')
      return client.request({
        route: requireProjectRoute('WSP-05'),
        path: { project_id: projectId, workspace_id: selected.workspace_id },
        query: { expected_revision: selected.revision }
      })
    },
    onSuccess: () => {
      const shouldActivateFallback = selected?.workspace_id === activeWorkspaceId
      const fallback = workspaces.find((workspace) => workspace.is_default)
        ?? workspaces.find((workspace) => workspace.workspace_id !== selected?.workspace_id)
        ?? null
      setSelectedId(fallback?.workspace_id ?? null)
      if (shouldActivateFallback && fallback !== null) onWorkspaceSelected(fallback.workspace_id)
      setEditing(false)
      setCreateMissing(false)
      setMakeDefault(false)
      setConfirmDelete(false)
      setAwaitingWorkspaceId(null)
      invalidate()
    }
  })

  if (projectId === null) return <EmptyState>Select a Project before managing Workspaces.</EmptyState>
  if (workspacesQuery.isPending) return <LoadingState>Loading Workspaces...</LoadingState>
  if (workspacesQuery.error !== null) return <ErrorDetail error={normalizeError(workspacesQuery.error)} />

  return (
    <div className="project-modal__list-pane workspace-manager">
      <Group justify="space-between" wrap="wrap">
        <div>
          <strong>Project Workspaces</strong>
          <div className="workspace-manager__hint">Each Workspace can contain one or more absolute folder paths.</div>
        </div>
        <Button disabled={save.isPending || remove.isPending} leftSection={<Plus size={14} />} onClick={startCreate} size="compact-sm">New Workspace</Button>
      </Group>
      <div className="workspace-manager__items">
        {workspaces.map((workspace) => (
          <UnstyledButton
            aria-pressed={workspace.workspace_id === selectedId}
            className={workspace.workspace_id === selectedId ? 'workspace-manager__item is-selected' : 'workspace-manager__item'}
            disabled={save.isPending || remove.isPending}
            key={workspace.workspace_id}
            onClick={() => chooseWorkspace(workspace)}
            type="button"
          >
            <span>{workspace.name}</span>
            {workspace.workspace_id === activeWorkspaceId && <Badge color="green" size="xs" variant="light">In use</Badge>}
            {workspace.is_default && <Badge size="xs" variant="light">Default</Badge>}
            <Badge color="gray" size="xs" variant="light">{workspace.paths.length} path{workspace.paths.length === 1 ? '' : 's'}</Badge>
          </UnstyledButton>
        ))}
      </div>
      {workspaces.length === 0 && <EmptyState>No Workspace is configured.</EmptyState>}
      {editing && (
        <Stack className="workspace-manager__form" gap="xs">
          <TextInput disabled={save.isPending || remove.isPending} label="Name" value={name} onChange={(event) => setName(event.target.value)} />
          <Textarea
            label="Folder paths"
            description="One absolute operating-system folder path per line."
            disabled={save.isPending || remove.isPending}
            minRows={4}
            value={pathsText}
            onChange={(event) => setPathsText(event.target.value)}
          />
          <Checkbox checked={createMissing} disabled={save.isPending || remove.isPending} label="Create missing folders" onChange={(event) => setCreateMissing(event.currentTarget.checked)} />
          {selected === null && (
            <Checkbox checked={makeDefault} disabled={save.isPending || remove.isPending} label="Use as Project default" onChange={(event) => setMakeDefault(event.currentTarget.checked)} />
          )}
          {(save.error !== null || remove.error !== null) && <Alert color="red">{normalizeError(save.error ?? remove.error).message}</Alert>}
          {confirmDelete && selected !== null && (
            <Alert color="red" title={`Delete ${selected.name}?`}>
              This removes the Workspace definition. Its folders and files remain on disk.
              <Group gap="xs" justify="flex-end" mt="xs">
                <Button disabled={remove.isPending} onClick={() => setConfirmDelete(false)} size="compact-sm" variant="subtle">Cancel</Button>
                <Button color="red" leftSection={<Trash2 size={14} />} loading={remove.isPending} onClick={() => remove.mutate()} size="compact-sm">Delete Workspace</Button>
              </Group>
            </Alert>
          )}
          <Group justify="flex-end">
            {selected !== null && !selected.is_default && (
              <Tooltip label="Delete unused Workspace">
                <ActionIcon aria-label="Delete Workspace" color="red" disabled={save.isPending || remove.isPending} onClick={() => setConfirmDelete(true)} variant="subtle">
                  <Trash2 size={15} />
                </ActionIcon>
              </Tooltip>
            )}
            <Button disabled={save.isPending || remove.isPending} onClick={cancelEdit} variant="subtle">Cancel</Button>
            <Button leftSection={<Save size={14} />} loading={save.isPending} onClick={() => {
              setConfirmDelete(false)
              save.mutate()
            }} disabled={remove.isPending || name.trim().length === 0 || parseWorkspacePaths(pathsText).length === 0}>
              {selected === null ? 'Create' : 'Save'}
            </Button>
          </Group>
        </Stack>
      )}
      {!editing && selected !== null && (
        <Stack className="workspace-manager__detail" gap="xs">
          <div className="workspace-manager__detail-header">
            <div className="workspace-manager__detail-title">
              <span>Selected Workspace</span>
              <div><strong>{selected.name}</strong>{selected.is_default && <Badge ml="xs" size="xs" variant="light">Default</Badge>}</div>
            </div>
            <div className="workspace-manager__detail-actions">
              {selected.workspace_id !== activeWorkspaceId && (
                <Button leftSection={<Check size={14} />} onClick={() => onWorkspaceSelected(selected.workspace_id)} size="compact-sm" variant="light">
                  Use Workspace
                </Button>
              )}
              <Tooltip label="Edit Workspace">
                <ActionIcon aria-label="Edit Workspace" onClick={startEdit} size="md" variant="light">
                  <Pencil size={14} />
                </ActionIcon>
              </Tooltip>
            </div>
          </div>
          <div className="workspace-manager__detail-paths">
            <span>Folders</span>
            {selected.paths.map((path) => <Code key={path}>{path}</Code>)}
          </div>
        </Stack>
      )}
    </div>
  )
}

function parseWorkspacePaths(value: string): readonly string[] {
  return [...new Set(value.split(/\r?\n/u).map((path) => path.trim()).filter((path) => path.length > 0))]
}

function joinAllowedPath(root: string, relativePath: string): string {
  if (relativePath.length === 0) return root
  const separator = root.includes('\\') ? '\\' : '/'
  return `${root.replace(/[\\/]+$/u, '')}${separator}${relativePath.replaceAll('/', separator)}`
}

function requireProjectRoute(id: string) {
  const route = ROUTE_BY_ID.get(id)
  if (route === undefined) throw new Error(`Missing ${id} Route Catalog entry.`)
  return route
}

function BrowseTab({
  browsePreferenceKey,
  client,
  selectedPath,
  onOpenFile,
  currentPath,
  onNavigate,
  onConfirm,
  workspaceId,
  workspacePaths
}: {
  readonly browsePreferenceKey: string
  readonly client: LensApiClient
  readonly selectedPath: string | null
  readonly onOpenFile: (path: string) => void
  readonly currentPath: string
  readonly onNavigate: (path: string) => void
  readonly onConfirm: () => void
  readonly workspaceId: string
  readonly workspacePaths: readonly string[]
}) {
  const preferences = usePreferences()
  const [creatingFolder, setCreatingFolder] = useState(false)
  const [newFolderName, setNewFolderName] = useState('')
  const listCall = useDirectCall(client, 'structured')
  const createFolderCall = useDirectCall(client)
  // Best-effort: opens the current folder in the Executor host's own native
  // file manager (Finder/Explorer/xdg-open). Only meaningful when this
  // browser and the Executor share a desktop session — on a headless/remote
  // Executor this surfaces a real error via ErrorDetail rather than a fake
  // success. `open_in_file_manager` defaults to no Agent Assignment (it's
  // human-only), but a Direct Call bypasses Agent Policy/Assignment entirely.
  const openFolderCall = useDirectCall(client)
  const roots = workspacePaths.map((path) => normalizeBrowsePath(path, isWindowsAbsolutePath(path)))
  const currentRoot = findWorkspaceRoot(currentPath, roots) ?? roots[0] ?? ''

  const refresh = (path: string): void => {
    if (path.length === 0) return
    const args: Record<string, unknown> = { pattern: '**/*', max_results: 5000 }
    args.path = path
    listCall.mutate({ capabilityId: 'glob', arguments: args, workspaceId })
  }

  const openCurrentInFileManager = (): void => {
    if (currentPath.length === 0) return
    openFolderCall.mutate({ capabilityId: 'open_in_file_manager', arguments: { path: currentPath }, workspaceId })
  }

  useEffect(() => {
    if (currentPath.length === 0) return
    // StrictMode cleans up its trial effect before this task runs, so only the
    // committed effect creates a Direct Call and owns its mutation observer.
    const timer = window.setTimeout(() => refresh(currentPath), 0)
    return () => window.clearTimeout(timer)
    // Deliberately only re-runs on navigation (`currentPath`) — this project has no
    // react-hooks lint plugin, so there's no exhaustive-deps rule to satisfy.
  }, [currentPath, workspaceId])

  // A confirmed per-Workspace browse path is a client-local starting point that can
  // outlive the folder it points
  // at — e.g. the backend container was recreated since, and its ephemeral
  // filesystem no longer has that folder. Verified live (2026-08-21): `glob` with a
  // `path` that doesn't exist returns `CALL_ARGUMENTS_INVALID` (`"The path does not
  // exist under the project."`). Rather than leaving the user stuck on a
  // permanent error banner for a folder that's gone, auto-recover once by
  // navigating back to the root and clearing the stale stored preference so it
  // isn't retried again next time the modal opens.
  useEffect(() => {
    if (listCall.error === null || currentPath.length === 0) return
    if (!(listCall.error instanceof LensApiError) || listCall.error.code !== 'CALL_ARGUMENTS_INVALID') return
    if (currentRoot.length === 0 || browsePathsEqual(currentPath, currentRoot)) return
    setPreferences({
      workspaceBrowsePaths: writeWorkspaceBrowsePreference(
        preferences.workspaceBrowsePaths,
        browsePreferenceKey,
        workspaceId,
        ''
      )
    })
    onNavigate(currentRoot)
  }, [listCall.error, currentPath])

  const globStructured = listCall.data?.structured
  const hasGlobMatches = isGlobMatches(globStructured)
  const matches = isGlobMatches(globStructured) ? globStructured.matches : []
  const { directories, files } = deriveChildren(matches, currentPath)
  const relativeCurrentPath = browsePathRelativeToRoot(currentRoot, currentPath)
  const segments = relativeCurrentPath.length === 0 ? [] : relativeCurrentPath.split('/')

  const submitNewFolder = (): void => {
    const name = newFolderName.trim()
    if (name.length === 0 || name.includes('/') || name === '.' || name === '..') return
    const placeholderPath = joinBrowsePath(currentPath, `${name}/placeholder.txt`)
    createFolderCall.mutate({
      capabilityId: 'write_file',
      arguments: {
        path: placeholderPath,
        content: 'This file exists only so the folder is not empty. Delete it once you have added real content.\n'
      },
      workspaceId
    }, {
      onSuccess: () => {
        setCreatingFolder(false)
        setNewFolderName('')
        refresh(currentPath)
      }
    })
  }

  return (
    <div className="project-modal__list-pane">
      <NativeSelect
        aria-label="Workspace folder"
        className="project-modal__folder-root"
        disabled={roots.length === 0}
        label="Workspace folder"
        onChange={(event) => onNavigate(event.target.value)}
        title={currentRoot}
        value={currentRoot}
      >
        {roots.map((root, index) => <option key={`${root}:${index}`} value={root}>{workspacePaths[index] ?? root}</option>)}
      </NativeSelect>
      <div className="project-modal__breadcrumbs">
        <Tooltip label="Workspace folder root"><ActionIcon aria-label="Workspace folder root" disabled={currentRoot.length === 0} onClick={() => onNavigate(currentRoot)} size="sm"><Home size={13} /></ActionIcon></Tooltip>
        {segments.map((segment, index) => (
          <span key={index}>
            <span className="project-modal__crumb-sep">/</span>
            <Button onClick={() => onNavigate(joinBrowsePath(currentRoot, segments.slice(0, index + 1).join('/')))} size="compact-xs" variant="subtle">{segment}</Button>
          </span>
        ))}
        {listCall.isPending && <Loader className="project-modal__crumb-spinner" size="xs" />}
        <Tooltip label="Open this folder in the server's native file manager">
          <ActionIcon
            aria-label="Open in Finder/Explorer"
            disabled={currentPath.length === 0}
            loading={openFolderCall.isPending}
            onClick={openCurrentInFileManager}
            size="sm"
          >
            <FolderOpen size={14} />
          </ActionIcon>
        </Tooltip>
        <Tooltip label="New folder"><ActionIcon aria-label="New folder" disabled={currentPath.length === 0} onClick={() => setCreatingFolder((current) => !current)} size="sm"><FolderPlus size={14} /></ActionIcon></Tooltip>
        <Button leftSection={<Check size={14} />} onClick={onConfirm}>Done</Button>
      </div>
      {openFolderCall.error !== null && <ErrorDetail error={normalizeError(openFolderCall.error)} />}
      {creatingFolder && (
        <div className="project-modal__query-row">
          <TextInput
            className="project-modal__query-input"
            value={newFolderName}
            placeholder="New folder name"
            autoFocus
            onChange={(event) => setNewFolderName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') submitNewFolder()
              if (event.key === 'Escape') {
                setCreatingFolder(false)
                setNewFolderName('')
              }
            }}
          />
          <Button
            disabled={newFolderName.trim().length === 0 || createFolderCall.isPending}
            leftSection={<FolderPlus size={14} />}
            loading={createFolderCall.isPending}
            onClick={submitNewFolder}
          >
            Create
          </Button>
        </div>
      )}
      {createFolderCall.error !== null && <ErrorDetail error={normalizeError(createFolderCall.error)} />}
      {listCall.error !== null && <ErrorDetail error={normalizeError(listCall.error)} />}
      {listCall.isSuccess && !hasGlobMatches && <Alert color="red">The folder listing could not be read.</Alert>}
      {listCall.isSuccess && hasGlobMatches && directories.length === 0 && files.length === 0 && (
        <EmptyState>This folder is empty.</EmptyState>
      )}
      <ul className="project-modal__file-list">
        {directories.map((name) => (
          <li key={`dir:${name}`}>
            <UnstyledButton
              className="project-modal__file project-modal__file--dir"
              onClick={() => onNavigate(joinBrowsePath(currentPath, name))}
            >
              <Folder size={14} /> <span>{name}</span>
            </UnstyledButton>
          </li>
        ))}
        {files.map((name) => {
          const fullPath = joinBrowsePath(currentPath, name)
          return (
            <li key={`file:${name}`}>
              <UnstyledButton className={fullPath === selectedPath ? 'project-modal__file is-active' : 'project-modal__file'} onClick={() => onOpenFile(fullPath)}>
                <FileText size={14} /> <span>{name}</span>
              </UnstyledButton>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

/**
 * There is no real "list this directory's immediate children" Capability — `glob`
 * always walks recursively and only returns files. Executor results use absolute
 * paths so multiple Workspace roots remain unambiguous. This derives an immediate-child
 * view by splitting each match on the first `/` after the selected root and
 * `currentPath` prefix: a remainder with
 * another `/` in it is a subdirectory (deduplicated by name), a remainder with none
 * is a leaf file directly in `currentPath`.
 */
function deriveChildren(matches: readonly string[], currentPath: string): { readonly directories: readonly string[]; readonly files: readonly string[] } {
  const normalizedCurrentPath = normalizeBrowsePath(currentPath, isWindowsAbsolutePath(currentPath))
  const prefix = normalizedCurrentPath.length === 0 ? '' : `${normalizedCurrentPath}/`
  const directorySet = new Set<string>()
  const fileSet = new Set<string>()
  for (const match of matches) {
    const normalizedMatch = normalizeBrowsePath(match, isWindowsAbsolutePath(normalizedCurrentPath))
    if (!browsePathStartsWith(normalizedMatch, prefix)) continue
    const remainder = normalizedMatch.slice(prefix.length)
    if (remainder.length === 0) continue
    const slashIndex = remainder.indexOf('/')
    if (slashIndex === -1) {
      fileSet.add(remainder)
    } else {
      directorySet.add(remainder.slice(0, slashIndex))
    }
  }
  return {
    directories: [...directorySet].sort((left, right) => left.localeCompare(right)),
    files: [...fileSet].sort((left, right) => left.localeCompare(right))
  }
}

function resolveWorkspaceBrowsePath(savedPath: string, workspacePaths: readonly string[]): string {
  const roots = workspacePaths.map((path) => normalizeBrowsePath(path, isWindowsAbsolutePath(path)))
  const primary = roots[0] ?? ''
  if (primary.length === 0 || savedPath.trim().length === 0) return primary
  const normalizedSaved = normalizeBrowsePath(
    savedPath,
    isWindowsAbsolutePath(savedPath) || isWindowsAbsolutePath(primary)
  )
  if (!isAbsoluteBrowsePath(normalizedSaved)) return joinBrowsePath(primary, normalizedSaved)
  return findWorkspaceRoot(normalizedSaved, roots) === null ? primary : normalizedSaved
}

function workspaceBrowsePreferenceKey(projectId: string, workspaceId: string): string {
  return JSON.stringify([projectId, workspaceId])
}

function writeWorkspaceBrowsePreference(
  paths: Readonly<Record<string, string>>,
  preferenceKey: string,
  legacyWorkspaceId: string,
  path: string
): Readonly<Record<string, string>> {
  const next = { ...paths }
  delete next[legacyWorkspaceId]
  next[preferenceKey] = path
  return next
}

function findWorkspaceRoot(path: string, roots: readonly string[]): string | null {
  const candidates = roots.filter((root) => browsePathIsWithin(root, path))
  return candidates.sort((left, right) => right.length - left.length)[0] ?? null
}

function browsePathRelativeToRoot(root: string, path: string): string {
  if (root.length === 0 || !browsePathIsWithin(root, path)) return ''
  const normalizedRoot = normalizeBrowsePath(root, isWindowsAbsolutePath(root))
  const normalizedPath = normalizeBrowsePath(path, isWindowsAbsolutePath(root))
  if (browsePathsEqual(normalizedRoot, normalizedPath)) return ''
  return normalizedPath.slice(normalizedRoot.length).replace(/^\/+/, '')
}

function browsePathIsWithin(root: string, path: string): boolean {
  const windowsPath = isWindowsAbsolutePath(root)
  const normalizedRoot = normalizeBrowsePath(root, windowsPath)
  const normalizedPath = normalizeBrowsePath(path, windowsPath)
  if (browsePathsEqual(normalizedRoot, normalizedPath)) return true
  const prefix = normalizedRoot.endsWith('/') ? normalizedRoot : `${normalizedRoot}/`
  return browsePathStartsWith(normalizedPath, prefix)
}

function browsePathStartsWith(path: string, prefix: string): boolean {
  return isWindowsAbsolutePath(path) || isWindowsAbsolutePath(prefix)
    ? path.toLocaleLowerCase('en-US').startsWith(prefix.toLocaleLowerCase('en-US'))
    : path.startsWith(prefix)
}

function browsePathsEqual(left: string, right: string): boolean {
  return isWindowsAbsolutePath(left) || isWindowsAbsolutePath(right)
    ? left.toLocaleLowerCase('en-US') === right.toLocaleLowerCase('en-US')
    : left === right
}

function joinBrowsePath(base: string, path: string): string {
  const windowsPath = isWindowsAbsolutePath(base)
  const normalizedBase = normalizeBrowsePath(base, windowsPath)
  const normalizedPath = normalizeBrowsePath(path, windowsPath).replace(/^\/+/, '')
  if (normalizedBase.length === 0) return normalizedPath
  return normalizedBase.endsWith('/') ? `${normalizedBase}${normalizedPath}` : `${normalizedBase}/${normalizedPath}`
}

function normalizeBrowsePath(value: string, windowsPath: boolean): string {
  let normalized = windowsPath ? value.replaceAll('\\', '/') : value
  if (windowsPath && normalized.startsWith('//')) {
    normalized = `//${normalized.slice(2).replace(/\/+/g, '/')}`
  } else {
    normalized = normalized.replace(/\/+/g, '/')
  }
  if (normalized.length > 1 && !/^[A-Za-z]:\/$/u.test(normalized)) normalized = normalized.replace(/\/+$/u, '')
  return normalized
}

function isAbsoluteBrowsePath(value: string): boolean {
  return value.startsWith('/') || isWindowsAbsolutePath(value)
}

function isWindowsAbsolutePath(value: string): boolean {
  return /^[A-Za-z]:[\\/]/u.test(value) || value.startsWith('\\\\') || value.startsWith('//')
}

function SearchTab({
  client,
  onOpenFile,
  workspaceId
}: {
  readonly client: LensApiClient
  readonly onOpenFile: (path: string) => void
  readonly workspaceId: string
}) {
  const [query, setQuery] = useState('')
  const [glob, setGlob] = useState('')
  const searchCall = useDirectCall(client, 'structured')

  const runSearch = (): void => {
    const args: Record<string, unknown> = { pattern: query, max_results: 200 }
    if (glob.trim().length > 0) args.glob = glob.trim()
    searchCall.mutate({ capabilityId: 'grep', arguments: args, workspaceId })
  }

  const searchStructured = searchCall.data?.structured
  const hasSearchMatches = isMatchArray(searchStructured)
  const matches = isMatchArray(searchStructured) ? searchStructured.matches : []

  return (
    <div className="project-modal__list-pane">
      <div className="project-modal__query-row">
        <TextInput className="project-modal__query-input" value={query} placeholder="Search text or regex" onChange={(event) => setQuery(event.target.value)} onKeyDown={(event) => {
          if (event.key === 'Enter') runSearch()
        }} />
        <Button disabled={query.trim().length === 0 || searchCall.isPending} leftSection={<Search size={14} />} loading={searchCall.isPending} onClick={runSearch}>Search</Button>
      </div>
      <TextInput className="project-modal__glob-filter" value={glob} placeholder="File filter" onChange={(event) => setGlob(event.target.value)} />
      {searchCall.error !== null && <ErrorDetail error={normalizeError(searchCall.error)} />}
      {searchCall.isSuccess && !hasSearchMatches && <Alert color="red">The search results could not be read.</Alert>}
      {searchCall.isSuccess && hasSearchMatches && matches.length === 0 && <EmptyState>No matches.</EmptyState>}
      <ul className="project-modal__file-list">
        {matches.map((match, index) => (
          <li key={`${match.path}:${match.line}:${index}`}>
            <UnstyledButton className="project-modal__file" onClick={() => onOpenFile(match.path)}>
              <FileText size={14} /> <span>{match.path}:{match.line}</span>
              <Code className="project-modal__match-text">{match.text}</Code>
            </UnstyledButton>
          </li>
        ))}
      </ul>
    </div>
  )
}

function FileViewer({
  path,
  call
}: {
  readonly path: string | null
  readonly call: ReturnType<typeof useDirectCall>
}) {
  if (path === null) return <EmptyState>Select a file to view its contents.</EmptyState>
  return (
    <div className="project-modal__file-viewer">
      <header>
        <Code>{path}</Code>
      </header>
      {call.isPending && <LoadingState>Loading…</LoadingState>}
      {call.error !== null && <ErrorDetail error={normalizeError(call.error)} />}
      {call.isSuccess && <pre className="project-modal__file-content">{call.data.text ?? ''}</pre>}
    </div>
  )
}

interface GrepMatch {
  readonly path: string
  readonly line: number
  readonly text: string
}

function isMatchArray(value: unknown): value is { readonly matches: readonly GrepMatch[] } {
  return typeof value === 'object' && value !== null && Array.isArray((value as { matches?: unknown }).matches)
}

function isGlobMatches(value: unknown): value is { readonly matches: readonly string[] } {
  return typeof value === 'object' && value !== null && Array.isArray((value as { matches?: unknown }).matches)
}

function normalizeError(error: unknown): LensApiError {
  if (error instanceof LensApiError) return error
  return new LensApiError({ message: error instanceof Error ? error.message : 'The operation failed.' })
}
