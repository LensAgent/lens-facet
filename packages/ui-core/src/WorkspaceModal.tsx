import { LensApiError, type LensApiClient } from '@lens/api-client'
import { Check, FileText, Folder, FolderPlus, FolderTree, Home, RefreshCw, Search, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useDirectCall } from './direct-call.js'
import { setPreferences, usePreferences } from './local-preferences.js'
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
 *   native OS "choose a directory" dialog here and there never can be one for this
 *   feature: a browser file/directory picker can only select a path on the machine
 *   running the browser, not on the machine running `lens-core`, and the backend has
 *   no Route or config field to change its one fixed `workspaceRoot` at runtime at
 *   all (verified — it's a literal argument passed into the server process at
 *   startup, not part of `config/lens.jsonc`). This instead lets you navigate
 *   *within* that one fixed root. There is also no real "list this directory's
 *   immediate children" Capability (`glob`/`grep` always walk recursively and only
 *   ever return files, never directories) — so each folder level is derived
 *   client-side from a recursive `glob(pattern:'**\/*', path: <that folder>)` call,
 *   splitting each match on the first `/` after the current prefix to find child
 *   directory names vs. leaf files. This is an approximation, not a real `readdir`:
 *   very large subtrees are capped by `max_results` and a folder with more files
 *   than that cap will silently miss some of its deeper contents.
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
    <div className="settings-overlay" role="presentation" onClick={onClose}>
      <div className="settings-modal workspace-modal" role="dialog" aria-modal="true" aria-label="Workspace" onClick={(event) => event.stopPropagation()}>
        <header className="settings-modal__header">
          <h2>Workspace</h2>
          <button className="icon-button" type="button" aria-label="Close workspace" title="Close workspace" onClick={onClose}>
            <X size={17} />
          </button>
        </header>
        <div className="workspace-modal__body">
          <div className="workspace-modal__panel">
            <div className="settings-subtabs">
              <button type="button" className={tab === 'browse' ? 'settings-subtabs__item is-active' : 'settings-subtabs__item'} onClick={() => setTab('browse')}>
                <FolderTree size={14} /> Browse
              </button>
              <button type="button" className={tab === 'search' ? 'settings-subtabs__item is-active' : 'settings-subtabs__item'} onClick={() => setTab('search')}>
                <Search size={14} /> Search
              </button>
            </div>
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
        </div>
      </div>
    </div>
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
        <button type="button" className="workspace-modal__crumb" onClick={() => onNavigate('')}>
          <Home size={13} />
        </button>
        {segments.map((segment, index) => (
          <span key={index}>
            <span className="workspace-modal__crumb-sep">/</span>
            <button type="button" className="workspace-modal__crumb" onClick={() => onNavigate(segments.slice(0, index + 1).join('/'))}>
              {segment}
            </button>
          </span>
        ))}
        {listCall.isPending && <RefreshCw size={13} className="spin workspace-modal__crumb-spinner" />}
        <button
          type="button"
          className="workspace-modal__crumb workspace-modal__new-folder-toggle"
          onClick={() => setCreatingFolder((current) => !current)}
          title="New folder"
        >
          <FolderPlus size={14} />
        </button>
        <button
          type="button"
          className="button button--primary workspace-modal__confirm"
          onClick={onConfirm}
          title="Remember this folder as the Workspace pill's starting point (client-local only — does not change the backend's workspaceRoot)"
        >
          <Check size={14} /> Confirm
        </button>
      </div>
      {creatingFolder && (
        <div className="workspace-modal__query-row">
          <input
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
          <button
            type="button"
            className="button button--primary"
            disabled={newFolderName.trim().length === 0 || createFolderCall.isPending}
            onClick={submitNewFolder}
          >
            {createFolderCall.isPending ? <RefreshCw size={14} className="spin" /> : <FolderPlus size={14} />} Create
          </button>
        </div>
      )}
      {createFolderCall.error !== null && <ErrorDetail error={normalizeError(createFolderCall.error)} />}
      {listCall.error !== null && <ErrorDetail error={normalizeError(listCall.error)} />}
      {listCall.isSuccess && directories.length === 0 && files.length === 0 && (
        <div className="empty-state">This folder is empty.</div>
      )}
      <ul className="workspace-modal__file-list">
        {directories.map((name) => (
          <li key={`dir:${name}`}>
            <button
              type="button"
              className="workspace-modal__file workspace-modal__file--dir"
              onClick={() => onNavigate(currentPath.length === 0 ? name : `${currentPath}/${name}`)}
            >
              <Folder size={14} /> <span>{name}</span>
            </button>
          </li>
        ))}
        {files.map((name) => {
          const fullPath = currentPath.length === 0 ? name : `${currentPath}/${name}`
          return (
            <li key={`file:${name}`}>
              <button type="button" className={fullPath === selectedPath ? 'workspace-modal__file is-active' : 'workspace-modal__file'} onClick={() => onOpenFile(fullPath)}>
                <FileText size={14} /> <span>{name}</span>
              </button>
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
        <input value={query} placeholder="Search text or regex" onChange={(event) => setQuery(event.target.value)} onKeyDown={(event) => {
          if (event.key === 'Enter') runSearch()
        }} />
        <button type="button" className="button button--primary" disabled={query.trim().length === 0 || searchCall.isPending} onClick={runSearch}>
          {searchCall.isPending ? <RefreshCw size={14} className="spin" /> : <Search size={14} />} Search
        </button>
      </div>
      <input className="workspace-modal__glob-filter" value={glob} placeholder="Optional glob filter (e.g. *.ts)" onChange={(event) => setGlob(event.target.value)} />
      {searchCall.error !== null && <ErrorDetail error={normalizeError(searchCall.error)} />}
      {searchCall.isSuccess && matches.length === 0 && <div className="empty-state">No matches.</div>}
      <ul className="workspace-modal__file-list">
        {matches.map((match, index) => (
          <li key={`${match.path}:${match.line}:${index}`}>
            <button type="button" className="workspace-modal__file" onClick={() => onOpenFile(match.path)}>
              <FileText size={14} /> <span>{match.path}:{match.line}</span>
              <code className="workspace-modal__match-text">{match.text}</code>
            </button>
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
  if (path === null) return <div className="empty-state">Select a file to view its contents.</div>
  return (
    <div className="workspace-modal__file-viewer">
      <header>
        <code>{path}</code>
      </header>
      {call.isPending && <div className="empty-state">Loading…</div>}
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
