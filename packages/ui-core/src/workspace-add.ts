import { dedupeName, deriveFolderName } from './folder-naming.js'

/**
 * What adding a chosen folder to a Project should do.
 *
 * Two facts about the Server shape this. A Workspace name is unique per Project, so a second folder
 * whose basename matches an existing Workspace is rejected; and re-adding a folder that is already a
 * Workspace is a request that cannot succeed, so it is worth recognising here rather than sending it
 * and reporting the rejection. Deciding in one pure function keeps both cases testable.
 */
export function workspaceAddition(
  chosenPath: string,
  existing: readonly { readonly name: string; readonly paths: readonly string[] }[]
): { readonly kind: 'duplicate'; readonly name: string } | { readonly kind: 'create'; readonly name: string } {
  const already = existing.find((workspace) => workspace.paths.includes(chosenPath))
  if (already !== undefined) return { kind: 'duplicate', name: already.name }
  // Distinct folders can share a basename, which the Project's unique name would reject.
  return { kind: 'create', name: dedupeName(deriveFolderName(chosenPath), existing.map((workspace) => workspace.name)) }
}
