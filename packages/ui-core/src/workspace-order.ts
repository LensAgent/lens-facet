/**
 * Client-local Workspace ordering for a Project card.
 *
 * Workspaces carry no ordinal on the server and there is no reorder Route, so the reader's order
 * lives in local preferences. That has consequences worth stating: the order is per browser, and a
 * Workspace added elsewhere has no place in it. Both are handled by treating the saved list as a
 * partial hint rather than the whole truth — unknown ids keep their server position, at the end,
 * and ids that have since been deleted are dropped.
 */
export function orderWorkspaces<T extends { readonly workspace_id: string }>(
  workspaces: readonly T[],
  order: readonly string[]
): readonly T[] {
  const rank = new Map(order.map((id, index) => [id, index]))
  const known = workspaces.filter((workspace) => rank.has(workspace.workspace_id))
  const rest = workspaces.filter((workspace) => !rank.has(workspace.workspace_id))
  const sorted = [...known].sort((left, right) =>
    (rank.get(left.workspace_id) ?? 0) - (rank.get(right.workspace_id) ?? 0))
  return [...sorted, ...rest]
}

/**
 * The order after moving one Workspace by one position. Returns the input unchanged when the move
 * would leave the list, so a caller can offer the control unconditionally and let this decide.
 */
export function moveWorkspace(ids: readonly string[], id: string, direction: -1 | 1): readonly string[] {
  const from = ids.indexOf(id)
  const to = from + direction
  if (from < 0 || to < 0 || to >= ids.length) return ids
  const next = [...ids]
  const [moved] = next.splice(from, 1)
  if (moved === undefined) return ids
  next.splice(to, 0, moved)
  return next
}
