import { LensApiError, ROUTE_BY_ID, type LensApiClient } from '@lens/api-client'
import type { ConfigOptions, ResultDocument, WorkspaceSummary } from '@lens/contracts-types'
import { queryKeys } from '@lens/domain'
import { ActionIcon, Alert, Badge, Button, Checkbox, Code, Group, Loader, Modal, NativeSelect, Stack, TextInput, Textarea, Tooltip, UnstyledButton } from '@mantine/core'
import { useExecutors, WorkspaceAccessError } from './CreateRemoteProject.js'
import { useMediaQuery } from '@mantine/hooks'
import { Check, FileText, Folder, FolderPlus, FolderTree, GitBranch, Home, Pencil, Plus, Save, Search, Settings, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useDirectCall } from './direct-call.js'
import { setPreferences, usePreferences } from './local-preferences.js'
import { EmptyState, LoadingState } from './presentation.js'
import { useProjectWorkspaces } from './project-list.js'
import { ResizableSplit } from './ResizableSplit.js'
import { ErrorDetail } from './RouteRunner.js'
import { useCapabilityCatalog } from './capability-catalog.js'
import { WorktreePanel } from './WorktreePanel.js'
import { appendDirectoryPage, type DirectoryListing } from './directory-listing.js'
import { useMessages } from './messages.js'

type ProjectPane = 'files' | 'workspaces' | 'worktree'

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
 *   browser is scoped to the active Workspace. Each folder is read in bounded pages.
 * - Search: `grep` for a literal/regex across files, optionally scoped by a glob
 *   filter; click a match to jump straight to reading that file.
 *
 * This is read-only in v1 for existing files — no `edit_file`/`patch_file` UI yet
 * (that's a much larger, separate feature: conflict handling, unsaved-changes
 * warnings, etc. — not asked for here). "New Folder" (2026-08-21) is the one
 * exception, and only because there's no other way to create an empty folder at
 * all: there is no `mkdir`-style Capability in the real backend. `edit_file` create does
 * recursively create parent directories as a side effect as part of the file commit,
 * so "New Folder" writes a small `placeholder.txt` file inside the new folder.
 *
 * Closing saves the selected-root browser position for this Workspace in local
 * preferences; it does not change the server-owned Workspace. That stored path can outlive the folder
 * (e.g. the backend container
 * gets recreated, wiping its ephemeral filesystem) — see `BrowseTab`'s
 * `CALL_ARGUMENTS_INVALID` recovery effect for what happens then.
 *
 * Reduced to the files (2026-09-12) at the user's request: this opens from a Task's "Project files"
 * and is a file browser, so the Project label, the Active Workspace selector and the tab bar are
 * gone — the caller already decided which Workspace, and the title says which. Search moved into the
 * browser's own action row and the Workspace manager behind one link at the foot of the panel, so
 * neither is lost: editing a Workspace's paths, renaming it, giving it several folders or making it
 * the Project default exists nowhere else in the UI.
 */
export function ProjectModal({
  client,
  onClose,
  projectId,
  projectName,
  workspaceId,
  onWorkspaceSelected,
  onProjectCreated
}: {
  readonly client: LensApiClient
  readonly onClose: () => void
  readonly projectId: string | null
  readonly projectName: string | null
  readonly workspaceId: string | null
  readonly onWorkspaceSelected: (workspaceId: string) => void
  readonly onProjectCreated: (projectId: string) => void
}) {
  const preferences = usePreferences()
  const compact = useMediaQuery('(max-width: 35rem)', undefined, { getInitialValueInEffect: false })
  const workspacesQuery = useProjectWorkspaces(client, projectId)
  const configOptions = useQuery({
    queryKey: queryKeys.route(client.scopeKey, 'CORE-15', {}, {}),
    queryFn: ({ signal }) => client.request<ConfigOptions>({ route: requireProjectRoute('CORE-15'), signal }),
    enabled: projectId !== null
  })
  const snapshotPaging = configOptions.isPending ? null : configOptions.data?.data.directory_snapshot_paging_supported === true
  const workspaces = workspacesQuery.data?.data.items ?? []
  const catalog = useCapabilityCatalog(client, 'tool')
  const worktreeAvailable = catalog.data?.data.items.some(item => item.capability_id === 'git_worktree_create') === true
  const selectedWorkspace = workspaces.find((workspace) => workspace.workspace_id === workspaceId) ?? null
  const browsePreferenceKey = projectId === null || workspaceId === null
    ? null
    : workspaceBrowsePreferenceKey(projectId, workspaceId)
  const storedBrowsePath = workspaceId === null || browsePreferenceKey === null
    ? ''
    : (preferences.workspaceBrowsePaths[browsePreferenceKey]
        ?? preferences.workspaceBrowsePaths[workspaceId]
        ?? '')
  const [pane, setPane] = useState<ProjectPane>(workspaceId === null ? 'workspaces' : 'files')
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

  // `read_file` answers `{ content }` -- the Executor's own response message -- so its payload is a
  // structured Result, not a text one. Asking for 'text' hydration meant a file larger than the
  // inline threshold was looked for among `text/plain` Artifacts that a `read_file` never produces.
  const fileCall = useDirectCall(client, 'structured')

  const openFile = (path: string): void => {
    if (workspaceId === null) return
    setSelectedPath(path)
    fileCall.mutate({ capabilityId: 'read_file', arguments: { path }, workspaceId })
  }

  // Closing is what saves the browse position. It used to need a "Done" button, which sat in the
  // action row looking like a commit of something server-owned -- it only ever wrote a client-local
  // starting point, and dismissing the modal any other way silently discarded it.
  const close = (): void => {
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
    if (workspaceId === null) setPane('workspaces')
  }, [workspaceId])

  return (
    <Modal
      centered
      classNames={{ content: compact ? 'facet-modal facet-modal--project facet-modal--compact' : 'facet-modal facet-modal--project', body: 'facet-modal__body' }}
      closeButtonProps={{ 'aria-label': 'Close files' }}
      fullScreen={compact}
      onClose={close}
      opened
      size="min(94vw, 88rem)"
      title={
        <span className="project-modal__title">
          <strong>{selectedWorkspace?.name ?? projectName ?? 'Files'}</strong>
          {selectedWorkspace !== null && <small>{selectedWorkspace.paths.join(', ')}</small>}
        </span>
      }
    >
        <ResizableSplit
          className={pane !== 'files' ? 'project-modal__body project-modal__body--single' : 'project-modal__body'}
          initialSize={320}
          maxSize={480}
          minSize={256}
          storageKey="project-browser"
        >
          <div className="project-modal__panel">
            {pane === 'files' && projectId !== null && workspaceId !== null && (
              <BrowseTab
                key={`${projectId}:${workspaceId}:${selectedWorkspace?.revision ?? 0}`}
                browsePreferenceKey={workspaceBrowsePreferenceKey(projectId, workspaceId)}
                client={client}
                selectedPath={selectedPath}
                onOpenFile={openFile}
                currentPath={currentPath}
                onNavigate={(path) => setBrowserLocation({ projectId, workspaceId, path })}
                snapshotPaging={snapshotPaging}
                workspaceId={workspaceId}
                workspacePaths={selectedWorkspace?.paths ?? []}
              />
            )}
            {pane === 'workspaces' && (
              <WorkspaceTab
                activeWorkspaceId={workspaceId}
                client={client}
                onWorkspaceSelected={onWorkspaceSelected}
                projectId={projectId}
              />
            )}
            {pane === 'worktree' && projectId !== null && workspaceId !== null && (
              <WorktreePanel key={projectId} client={client} projectId={projectId} sourceWorkspaceId={workspaceId}
                workspaces={workspaces} onProjectCreated={onProjectCreated} />
            )}
            {/* The one route to editing a Workspace's paths, renaming it, giving it several folders or
                making it the Project default. Nothing else in the UI can do any of those. */}
            <button
              className="project-modal__manage"
              onClick={() => setPane(pane === 'files' ? 'workspaces' : 'files')}
              type="button"
            >
              {pane !== 'files'
                ? <><FolderTree size={13} /> Back to files</>
                : <><Settings size={13} /> Manage workspaces</>}
            </button>
            {pane === 'files' && worktreeAvailable && workspaceId !== null && <button
              className="project-modal__manage" onClick={() => setPane('worktree')} type="button">
              <GitBranch size={13} /> Create Worktree
            </button>}
          </div>
          <div className="project-modal__viewer" hidden={pane !== 'files'}>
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
  projectId
}: {
  readonly activeWorkspaceId: string | null
  readonly client: LensApiClient
  readonly onWorkspaceSelected: (workspaceId: string) => void
  readonly projectId: string | null
}) {
  const queryClient = useQueryClient()
  const workspacesQuery = useProjectWorkspaces(client, projectId)
  const workspaces = workspacesQuery.data?.data.items ?? []
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [editing, setEditing] = useState(false)
  const [name, setName] = useState('Workspace')
  const [pathsText, setPathsText] = useState('')
  const [createMissing, setCreateMissing] = useState(false)
  const [makeDefault, setMakeDefault] = useState(false)
  const [executorId, setExecutorId] = useState('local')
  const executors = useExecutors(client)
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
    const initial = executors.data?.data.items.find(item => item.is_local) ?? executors.data?.data.items[0]
    setExecutorId(initial?.executor_id ?? '')
    setPathsText(initial?.default_workspace_path ?? '')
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

  const folderExecutorId = selected?.executor_id ?? executorId
  const canChooseFolder = executors.data?.data.items.some(item => item.executor_id === folderExecutorId && item.is_local) === true
  const chooseFolder = useMutation({
    mutationFn: () => client.request<{ cancelled: boolean; chosen_path: string }>({ route: ROUTE_BY_ID.get('PRJ-11')!, body: { executor_id: folderExecutorId }, timeoutMs: 610_000 }),
    onSuccess: result => {
      if (result.data.cancelled) return
      setPathsText(current => {
        const defaultPath = executors.data?.data.items.find(item => item.executor_id === folderExecutorId)?.default_workspace_path
        const paths = current === defaultPath ? [] : parseWorkspacePaths(current)
        return [...new Set([...paths, result.data.chosen_path])].join('\n')
      })
    }
  })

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
          body: { name: name.trim(), paths, executor_id: executorId, is_default: makeDefault, create_if_missing: createMissing }
        })
      }
      return client.request<WorkspaceSummary>({
        route: requireProjectRoute('WSP-04'),
        path: { project_id: projectId, workspace_id: selected.workspace_id },
        body: {
          name: name.trim(),
          paths,
          expected_revision: selected.revision,
          is_default: selected.is_default,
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
            <Badge size="xs" variant="light">{workspace.executor_id ?? 'remote'}</Badge>
            {workspace.workspace_id === activeWorkspaceId && <Badge color="green" size="xs" variant="light">In use</Badge>}
            {workspace.is_default && <Badge size="xs" variant="light">Default</Badge>}
            <Badge color="gray" size="xs" variant="light">{workspace.paths.length} path{workspace.paths.length === 1 ? '' : 's'}</Badge>
          </UnstyledButton>
        ))}
      </div>
      {workspaces.length === 0 && <EmptyState>No Workspace is configured.</EmptyState>}
      {editing && (
        <Stack className="workspace-manager__form" gap="xs">
          {selected === null ? <NativeSelect disabled={chooseFolder.isPending || save.isPending} label="Executor" value={executorId} onChange={event => { setExecutorId(event.target.value); setPathsText(executors.data?.data.items.find(item => item.executor_id === event.target.value)?.default_workspace_path ?? ''); chooseFolder.reset() }} data={(executors.data?.data.items ?? []).map(item => ({ label: item.name, value: item.executor_id }))} /> : <Badge>{executors.data?.data.items.find(item => item.executor_id === folderExecutorId)?.name ?? folderExecutorId}</Badge>}
          <TextInput disabled={save.isPending || remove.isPending} label="Name" value={name} onChange={(event) => setName(event.target.value)} />
          <Textarea
            label="Folder paths"
            description={canChooseFolder ? 'One absolute path per line. Choose folders on this computer below.' : 'Enter absolute server paths manually, one per line.'}
            disabled={save.isPending || remove.isPending}
            minRows={4}
            value={pathsText}
            onChange={(event) => setPathsText(event.target.value)}
          />
          {canChooseFolder && <Button variant="light" loading={chooseFolder.isPending} disabled={save.isPending} onClick={() => chooseFolder.mutate()}>Choose folder…</Button>}
          {chooseFolder.error && <WorkspaceAccessError error={chooseFolder.error} isLocal={canChooseFolder} />}
          <Checkbox checked={createMissing} disabled={save.isPending || remove.isPending} label="Create missing folders" onChange={(event) => setCreateMissing(event.currentTarget.checked)} />
          {selected === null && (
            <Checkbox checked={makeDefault} disabled={save.isPending || remove.isPending} label="Use as Project default" onChange={(event) => setMakeDefault(event.currentTarget.checked)} />
          )}
          {save.error && <WorkspaceAccessError error={save.error} isLocal={canChooseFolder} />}
          {remove.error && <Alert color="red">{normalizeError(remove.error).message}</Alert>}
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
            }} disabled={chooseFolder.isPending || remove.isPending || name.trim().length === 0 || parseWorkspacePaths(pathsText).length === 0}>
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
  snapshotPaging,
  workspaceId,
  workspacePaths
}: {
  readonly browsePreferenceKey: string
  readonly client: LensApiClient
  readonly selectedPath: string | null
  readonly onOpenFile: (path: string) => void
  readonly currentPath: string
  readonly onNavigate: (path: string) => void
  readonly snapshotPaging: boolean | null
  readonly workspaceId: string
  readonly workspacePaths: readonly string[]
}) {
  const preferences = usePreferences()
  const t = useMessages()
  const [creatingFolder, setCreatingFolder] = useState(false)
  const [searching, setSearching] = useState(false)
  const [newFolderName, setNewFolderName] = useState('')
  const [listing, setListing] = useState<{ readonly path: string; readonly snapshotPaging: boolean; readonly data: DirectoryListing } | null>(null)
  const [listError, setListError] = useState<{ readonly path: string; readonly snapshotPaging: boolean; readonly error: unknown } | null>(null)
  const requestNumber = useRef(0)
  const listCall = useDirectCall(client, 'structured')
  const createFolderCall = useDirectCall(client)
  const roots = workspacePaths.map((path) => normalizeBrowsePath(path, isWindowsAbsolutePath(path)))
  const currentRoot = findWorkspaceRoot(currentPath, roots) ?? roots[0] ?? ''

  const refresh = (path: string, previous: DirectoryListing | null = null): void => {
    if (path.length === 0 || snapshotPaging === null) return
    const request = ++requestNumber.current
    if (previous === null) setListing(null)
    setListError(null)
    listCall.mutate({ capabilityId: 'read_file', arguments: { path, offset: previous?.nextOffset ?? 0, max_lines: 250, max_bytes: 65536,
      ...(snapshotPaging ? { directory_nul_delimited: true } : {}),
      ...(snapshotPaging && previous?.directoryDigest != null ? { directory_digest: previous.directoryDigest } : {}) }, workspaceId }, {
      onSuccess: result => {
        if (request !== requestNumber.current) return
        const page = appendDirectoryPage(result.structured, previous, isWindowsAbsolutePath(path), snapshotPaging)
        if (page === null) setListError({ path, snapshotPaging, error: new LensApiError({ code: 'CLIENT_RESPONSE_INVALID', message: 'The directory listing is incomplete or changed. Refresh to try again.' }) })
        else setListing({ path, snapshotPaging, data: page })
      },
      onError: error => { if (request === requestNumber.current) setListError({ path, snapshotPaging, error }) }
    })
  }

  useEffect(() => {
    if (currentPath.length === 0 || snapshotPaging === null) return
    // StrictMode cleans up its trial effect before this task runs, so only the
    // committed effect creates a Direct Call and owns its mutation observer.
    const timer = window.setTimeout(() => refresh(currentPath), 0)
    return () => { window.clearTimeout(timer); requestNumber.current += 1 }
    // Deliberately only re-runs on navigation (`currentPath`) — this project has no
    // react-hooks lint plugin, so there's no exhaustive-deps rule to satisfy.
  }, [currentPath, workspaceId, snapshotPaging])

  // A confirmed per-Workspace browse path is a client-local starting point that can
  // outlive the folder it points
  // at — e.g. the backend container was recreated since, and its ephemeral
  // filesystem no longer has that folder. Rather than leaving the user stuck on a
  // permanent error banner for a folder that's gone, auto-recover once by
  // navigating back to the root and clearing the stale stored preference so it
  // isn't retried again next time the modal opens.
  useEffect(() => {
    if (listError === null || listError.path !== currentPath || listError.snapshotPaging !== snapshotPaging || currentPath.length === 0) return
    if (!(listError.error instanceof LensApiError) || listError.error.code !== 'CALL_ARGUMENTS_INVALID') return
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
  }, [listError, currentPath])

  const currentListing = listing?.path === currentPath && listing.snapshotPaging === snapshotPaging ? listing.data : null
  const directories = currentListing?.entries.filter(entry => entry.directory).map(entry => entry.name) ?? []
  const files = currentListing?.entries.filter(entry => !entry.directory).map(entry => entry.name) ?? []
  const currentError = listError?.path === currentPath && listError.snapshotPaging === snapshotPaging ? listError.error : null
  const relativeCurrentPath = browsePathRelativeToRoot(currentRoot, currentPath)
  const segments = relativeCurrentPath.length === 0 ? [] : relativeCurrentPath.split('/')

  const submitNewFolder = (): void => {
    const name = newFolderName.trim()
    if (name.length === 0 || name.includes('/') || name === '.' || name === '..') return
    const placeholderPath = joinBrowsePath(currentPath, `${name}/placeholder.txt`)
    createFolderCall.mutate({
      capabilityId: 'edit_file',
      arguments: {
        path: placeholderPath,
        operation: 'create',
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
      {/* A Workspace may hold several folders, and then the reader has to be told which one they are
          in. With one folder the select was a control with a single option, restating the title. */}
      {roots.length > 1 && (
        <NativeSelect
          aria-label="Workspace folder"
          className="project-modal__folder-root"
          onChange={(event) => onNavigate(event.target.value)}
          title={currentRoot}
          value={currentRoot}
        >
          {roots.map((root, index) => <option key={`${root}:${index}`} value={root}>{workspacePaths[index] ?? root}</option>)}
        </NativeSelect>
      )}
      <div className="project-modal__breadcrumbs">
        <Tooltip label="Workspace folder root"><ActionIcon aria-label="Workspace folder root" disabled={currentRoot.length === 0} onClick={() => onNavigate(currentRoot)} size="sm"><Home size={13} /></ActionIcon></Tooltip>
        {segments.map((segment, index) => (
          <span key={index}>
            <span className="project-modal__crumb-sep">/</span>
            <Button onClick={() => onNavigate(joinBrowsePath(currentRoot, segments.slice(0, index + 1).join('/')))} size="compact-xs" variant="subtle">{segment}</Button>
          </span>
        ))}
        {listCall.isPending && <Loader className="project-modal__crumb-spinner" size="xs" />}
        <Tooltip label="New folder"><ActionIcon aria-label="New folder" disabled={currentPath.length === 0} onClick={() => setCreatingFolder((current) => !current)} size="sm"><FolderPlus size={14} /></ActionIcon></Tooltip>
        <Tooltip label={searching ? 'Back to the folder listing' : 'Search this Workspace'}>
          <ActionIcon
            aria-label={searching ? 'Back to the folder listing' : 'Search this Workspace'}
            aria-pressed={searching}
            onClick={() => setSearching((current) => !current)}
            size="sm"
            variant={searching ? 'filled' : 'default'}
          >
            <Search size={14} />
          </ActionIcon>
        </Tooltip>
      </div>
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
      {searching && <SearchTab client={client} onOpenFile={onOpenFile} workspaceId={workspaceId} />}
      {!searching && (
        <>
          {currentError !== null && <><ErrorDetail error={normalizeError(currentError)} />
            <Button type="button" size="compact-sm" variant="default" onClick={() => refresh(currentPath)}>Refresh folder</Button></>}
          {currentListing !== null && snapshotPaging === false && <p className="settings-note">{t.legacyDirectoryPaging}</p>}
          {currentListing?.eof === true && directories.length === 0 && files.length === 0 && (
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
          {currentListing !== null && !currentListing.eof && currentError === null && <Button type="button" size="compact-sm" variant="subtle"
            loading={listCall.isPending} onClick={() => refresh(currentPath, currentListing)}>Load more</Button>}
        </>
      )}
    </div>
  )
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

  // No wrapper of its own: this renders inside the browser's pane, in place of the folder listing.
  return (
    <>
      <div className="project-modal__query-row">
        <TextInput autoFocus className="project-modal__query-input" value={query} placeholder="Search text or regex" onChange={(event) => setQuery(event.target.value)} onKeyDown={(event) => {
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
    </>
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
      {call.isSuccess && <pre className="project-modal__file-content">{readFileText(call.data)}</pre>}
    </div>
  )
}

/**
 * The text of a `read_file` Result. The Capability answers the Executor's own `ReadFile` message,
 * `{ content }`, so the payload is a structured Result and `ResultDocument.text` is null -- reading
 * only `text` showed every file as empty. `text` is still honoured first for any Capability that
 * does produce a bare string.
 */
export function readFileText(result: ResultDocument | undefined): string {
  if (result === undefined) return ''
  if (typeof result.text === 'string') return result.text
  const structured = result.structured
  if (structured === null || Array.isArray(structured)) return ''
  const content = (structured as Readonly<Record<string, unknown>>).content
  return typeof content === 'string' ? content : ''
}

interface GrepMatch {
  readonly path: string
  readonly line: number
  readonly text: string
}

function isMatchArray(value: unknown): value is { readonly matches: readonly GrepMatch[] } {
  return typeof value === 'object' && value !== null && Array.isArray((value as { matches?: unknown }).matches)
}

function normalizeError(error: unknown): LensApiError {
  if (error instanceof LensApiError) return error
  return new LensApiError({ message: error instanceof Error ? error.message : 'The operation failed.' })
}
