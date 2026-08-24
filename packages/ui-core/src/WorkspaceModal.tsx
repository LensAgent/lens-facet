import { LensApiError, type LensApiClient } from '@lens/api-client'
import { ActionIcon, Button, Code, Loader, Modal, Tabs, TextInput, Tooltip, UnstyledButton } from '@mantine/core'
import { useMediaQuery } from '@mantine/hooks'
import { Check, FileText, Folder, FolderPlus, FolderTree, Home, Search } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useDirectCall } from './direct-call.js'
import { setPreferences, usePreferences } from './local-preferences.js'
import { EmptyState, LoadingState } from './presentation.js'
import { ResizableSplit } from './ResizableSplit.js'
import { ErrorDetail } from './RouteRunner.js'

type WorkspaceTab = 'browse' | 'search'

/**
 * "Open Workspace" (2026-08-21) — a real file browser/search/viewer, made possible
 * by the `lens-core` backend's Capability expansion (`glob`/`grep`/`read_file`, see
 * `docs/design/webui-chat-redesign-plan.md` §6.13). Earlier this session the user
 * asked for something like this and it was declined — at the time there was no
 * directory-listing Capability at all, only `workspace_file_read`/`_write` for an
 * already-known exact path. `glob` now fills that gap.
 *
 * Every operation here is a `CALL-02` Direct Call (`useDirectCall`), not tied to any
 * Task/Agent/Session — this is why the entry point lives in the sidebar footer next
 * to Settings, not inside a session view. Two sub-tabs:
 * - Browse: real folder navigation (2026-08-21) — click a folder to descend, click a
 *   breadcrumb segment to jump back up, click a file to `read_file` it. There is no
 *   native OS "choose a directory" dialog here because a browser picker selects
 *   a path on the browser machine, not on the machine running `lens-core`. The
 *   backend currently has one fixed `workspaceRoot` at startup (not a config
 *   field), so this UI navigates *within* that root. A native picker or a
 *   first-class directory listing contract can be added after the required
 *   platform and backend contracts are defined. For the current `glob`-based
 *   browser, each folder level is derived client-side from a recursive call;
 *   large subtrees are capped by `max_results`.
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
 * "Confirm" (2026-08-21) — after creating or navigating into a folder, a Confirm
 * button saves the current path as `local-preferences.ts`'s `workspaceScopePath`
 * and closes the modal. This is a client-local "remember where I was" starting
 * point for next time, and what the "Open Workspace" pill's label reflects in
 * `SessionComposer.tsx` — it is *not* a way to change the backend's actual
 * `workspaceRoot` (still fixed, still only navigable within, per the note above).
 * That stored path can outlive the folder it points at (e.g. the backend container
 * gets recreated, wiping its ephemeral filesystem) — see `BrowseTab`'s
 * `CALL_ARGUMENTS_INVALID` recovery effect for what happens then.
 */
export function WorkspaceModal({ client, onClose }: { readonly client: LensApiClient; readonly onClose: () => void }) {
  const preferences = usePreferences()
  const compact = useMediaQuery('(max-width: 35rem)', undefined, { getInitialValueInEffect: false })
  const [tab, setTab] = useState<WorkspaceTab>('browse')
  const [selectedPath, setSelectedPath] = useState<string | null>(null)
  const [currentPath, setCurrentPath] = useState(preferences.workspaceScopePath)

  const fileCall = useDirectCall(client)

  const openFile = (path: string): void => {
    setSelectedPath(path)
    fileCall.mutate({ capabilityId: 'read_file', arguments: { path } })
  }

  const confirmScope = (): void => {
    setPreferences({ workspaceScopePath: currentPath })
    onClose()
  }

  return (
    <Modal
      centered
      classNames={{ content: compact ? 'facet-modal facet-modal--workspace facet-modal--compact' : 'facet-modal facet-modal--workspace', body: 'facet-modal__body' }}
      closeButtonProps={{ 'aria-label': 'Close workspace' }}
      fullScreen={compact}
      onClose={onClose}
      opened
      size="min(94vw, 88rem)"
      title="Workspace"
    >
        <ResizableSplit className="workspace-modal__body" initialSize={320} maxSize={480} minSize={256} storageKey="workspace-browser">
          <div className="workspace-modal__panel">
            <Tabs onChange={(value) => value !== null && setTab(value as WorkspaceTab)} value={tab}>
              <Tabs.List>
                <Tabs.Tab leftSection={<FolderTree size={14} />} value="browse">Browse</Tabs.Tab>
                <Tabs.Tab leftSection={<Search size={14} />} value="search">Search</Tabs.Tab>
              </Tabs.List>
            </Tabs>
            {tab === 'browse' && (
              <BrowseTab
                client={client}
                selectedPath={selectedPath}
                onOpenFile={openFile}
                currentPath={currentPath}
                onNavigate={setCurrentPath}
                onConfirm={confirmScope}
              />
            )}
            {tab === 'search' && <SearchTab client={client} onOpenFile={openFile} />}
          </div>
          <div className="workspace-modal__viewer">
            <FileViewer path={selectedPath} call={fileCall} />
          </div>
        </ResizableSplit>
    </Modal>
  )
}

function BrowseTab({
  client,
  selectedPath,
  onOpenFile,
  currentPath,
  onNavigate,
  onConfirm
}: {
  readonly client: LensApiClient
  readonly selectedPath: string | null
  readonly onOpenFile: (path: string) => void
  readonly currentPath: string
  readonly onNavigate: (path: string) => void
  readonly onConfirm: () => void
}) {
  const [creatingFolder, setCreatingFolder] = useState(false)
  const [newFolderName, setNewFolderName] = useState('')
  const listCall = useDirectCall(client)
  const createFolderCall = useDirectCall(client)

  const refresh = (path: string): void => {
    const args: Record<string, unknown> = { pattern: '**/*', max_results: 5000 }
    if (path.length > 0) args.path = path
    listCall.mutate({ capabilityId: 'glob', arguments: args })
  }

  useEffect(() => {
    refresh(currentPath)
    // Deliberately only re-runs on navigation (`currentPath`) — this project has no
    // react-hooks lint plugin, so there's no exhaustive-deps rule to satisfy.
  }, [currentPath])

  // A confirmed `workspaceScopePath` (`local-preferences.ts`, set by "Confirm"
  // below) is a client-local starting point that can outlive the folder it points
  // at — e.g. the backend container was recreated since, and its ephemeral
  // filesystem no longer has that folder. Verified live (2026-08-21): `glob` with a
  // `path` that doesn't exist returns `CALL_ARGUMENTS_INVALID` (`"The path does not
  // exist under the workspace."`). Rather than leaving the user stuck on a
  // permanent error banner for a folder that's gone, auto-recover once by
  // navigating back to the root and clearing the stale stored preference so it
  // isn't retried again next time the modal opens.
  useEffect(() => {
    if (listCall.error === null || currentPath.length === 0) return
    if (!(listCall.error instanceof LensApiError) || listCall.error.code !== 'CALL_ARGUMENTS_INVALID') return
    setPreferences({ workspaceScopePath: '' })
    onNavigate('')
  }, [listCall.error, currentPath])

  const matches = isGlobMatches(listCall.data?.structured) ? listCall.data.structured.matches : []
  const { directories, files } = deriveChildren(matches, currentPath)
  const segments = currentPath.length === 0 ? [] : currentPath.split('/')

  const submitNewFolder = (): void => {
    const name = newFolderName.trim()
    if (name.length === 0 || name.includes('/') || name === '.' || name === '..') return
    const placeholderPath = currentPath.length === 0 ? `${name}/placeholder.txt` : `${currentPath}/${name}/placeholder.txt`
    createFolderCall.mutate({
      capabilityId: 'write_file',
      arguments: {
        path: placeholderPath,
        content: 'This file exists only so the folder is not empty. Delete it once you have added real content.\n'
      }
    }, {
      onSuccess: () => {
        setCreatingFolder(false)
        setNewFolderName('')
        refresh(currentPath)
      }
    })
  }

  return (
    <div className="workspace-modal__list-pane">
      <div className="workspace-modal__breadcrumbs">
        <Tooltip label="Workspace root"><ActionIcon aria-label="Workspace root" onClick={() => onNavigate('')} size="sm"><Home size={13} /></ActionIcon></Tooltip>
        {segments.map((segment, index) => (
          <span key={index}>
            <span className="workspace-modal__crumb-sep">/</span>
            <Button onClick={() => onNavigate(segments.slice(0, index + 1).join('/'))} size="compact-xs" variant="subtle">{segment}</Button>
          </span>
        ))}
        {listCall.isPending && <Loader className="workspace-modal__crumb-spinner" size="xs" />}
        <Tooltip label="New folder"><ActionIcon aria-label="New folder" onClick={() => setCreatingFolder((current) => !current)} size="sm"><FolderPlus size={14} /></ActionIcon></Tooltip>
        <Button leftSection={<Check size={14} />} onClick={onConfirm}>Confirm</Button>
      </div>
      {creatingFolder && (
        <div className="workspace-modal__query-row">
          <TextInput
            className="workspace-modal__query-input"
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
      {listCall.isSuccess && directories.length === 0 && files.length === 0 && (
        <EmptyState>This folder is empty.</EmptyState>
      )}
      <ul className="workspace-modal__file-list">
        {directories.map((name) => (
          <li key={`dir:${name}`}>
            <UnstyledButton
              className="workspace-modal__file workspace-modal__file--dir"
              onClick={() => onNavigate(currentPath.length === 0 ? name : `${currentPath}/${name}`)}
            >
              <Folder size={14} /> <span>{name}</span>
            </UnstyledButton>
          </li>
        ))}
        {files.map((name) => {
          const fullPath = currentPath.length === 0 ? name : `${currentPath}/${name}`
          return (
            <li key={`file:${name}`}>
              <UnstyledButton className={fullPath === selectedPath ? 'workspace-modal__file is-active' : 'workspace-modal__file'} onClick={() => onOpenFile(fullPath)}>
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
 * always walks recursively and only returns files. This derives an immediate-child
 * view from a recursive match list by splitting each match (relative to the
 * workspace root) on the first `/` after the `currentPath` prefix: a remainder with
 * another `/` in it is a subdirectory (deduplicated by name), a remainder with none
 * is a leaf file directly in `currentPath`.
 */
function deriveChildren(matches: readonly string[], currentPath: string): { readonly directories: readonly string[]; readonly files: readonly string[] } {
  const prefix = currentPath.length === 0 ? '' : `${currentPath}/`
  const directorySet = new Set<string>()
  const fileSet = new Set<string>()
  for (const match of matches) {
    if (!match.startsWith(prefix)) continue
    const remainder = match.slice(prefix.length)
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

function SearchTab({ client, onOpenFile }: { readonly client: LensApiClient; readonly onOpenFile: (path: string) => void }) {
  const [query, setQuery] = useState('')
  const [glob, setGlob] = useState('')
  const searchCall = useDirectCall(client)

  const runSearch = (): void => {
    const args: Record<string, unknown> = { pattern: query, max_results: 200 }
    if (glob.trim().length > 0) args.glob = glob.trim()
    searchCall.mutate({ capabilityId: 'grep', arguments: args })
  }

  const matches = isMatchArray(searchCall.data?.structured) ? searchCall.data?.structured.matches ?? [] : []

  return (
    <div className="workspace-modal__list-pane">
      <div className="workspace-modal__query-row">
        <TextInput className="workspace-modal__query-input" value={query} placeholder="Search text or regex" onChange={(event) => setQuery(event.target.value)} onKeyDown={(event) => {
          if (event.key === 'Enter') runSearch()
        }} />
        <Button disabled={query.trim().length === 0 || searchCall.isPending} leftSection={<Search size={14} />} loading={searchCall.isPending} onClick={runSearch}>Search</Button>
      </div>
      <TextInput className="workspace-modal__glob-filter" value={glob} placeholder="File filter" onChange={(event) => setGlob(event.target.value)} />
      {searchCall.error !== null && <ErrorDetail error={normalizeError(searchCall.error)} />}
      {searchCall.isSuccess && matches.length === 0 && <EmptyState>No matches.</EmptyState>}
      <ul className="workspace-modal__file-list">
        {matches.map((match, index) => (
          <li key={`${match.path}:${match.line}:${index}`}>
            <UnstyledButton className="workspace-modal__file" onClick={() => onOpenFile(match.path)}>
              <FileText size={14} /> <span>{match.path}:{match.line}</span>
              <Code className="workspace-modal__match-text">{match.text}</Code>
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
    <div className="workspace-modal__file-viewer">
      <header>
        <Code>{path}</Code>
      </header>
      {call.isPending && <LoadingState>Loading…</LoadingState>}
      {call.error !== null && <ErrorDetail error={normalizeError(call.error)} />}
      {call.isSuccess && <pre className="workspace-modal__file-content">{call.data.text ?? ''}</pre>}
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
