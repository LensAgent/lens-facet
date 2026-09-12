import { deriveFolderName } from './folder-naming.js'

export interface WorkspaceLike {
  readonly workspace_id: string
  readonly name: string
  readonly is_default: boolean
  readonly paths: readonly string[]
  readonly revision: string | number
}

export type FolderAddition =
  | { readonly kind: 'duplicate'; readonly name: string }
  | { readonly kind: 'no-default' }
  | {
    readonly kind: 'extend'
    readonly workspace: WorkspaceLike
    readonly paths: readonly string[]
    readonly folder: string
  }

/**
 * What choosing a folder should do to a Project's Workspaces.
 *
 * It extends the default Workspace rather than creating a new one. An Agent is bound to exactly one
 * Workspace and its file tools see only that Workspace's paths, so a folder in a Workspace of its
 * own is invisible to every Agent that is not bound to it -- the reason a Skill in one Workspace
 * could not read data in another. A Workspace holds an ordered list of paths for this purpose.
 *
 * The new folder goes last. The first path is the primary one that relative paths resolve against,
 * so appending never changes where existing instructions point.
 */
export function folderAddition(chosenPath: string, existing: readonly WorkspaceLike[]): FolderAddition {
  const already = existing.find((workspace) => workspace.paths.includes(chosenPath))
  if (already !== undefined) return { kind: 'duplicate', name: already.name }
  const target = existing.find((workspace) => workspace.is_default)
  if (target === undefined) return { kind: 'no-default' }
  return {
    kind: 'extend',
    workspace: target,
    paths: [...target.paths, chosenPath],
    folder: deriveFolderName(chosenPath)
  }
}
