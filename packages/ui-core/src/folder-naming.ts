// Shared by the sidebar's "New Project" (App.tsx) and per-Project "Add
// Workspace" (TaskTree.tsx) actions — both create a Project/Workspace named
// after a folder chosen via the Executor host's native picker (PRJ-11).

// The chosen path always comes from the Executor host's own OS, so it may
// use either separator regardless of which OS the browser is on.
export function deriveFolderName(path: string): string {
  const normalized = path.replace(/[/\\]+$/u, '')
  const segments = normalized.split(/[/\\]/u)
  const last = segments[segments.length - 1] ?? ''
  // A filesystem root has no last segment: `/` normalizes to an empty string. Naming a Project ''
  // or labelling a Workspace with nothing is worse than showing the path itself.
  return last.length > 0 ? last : path
}

export function dedupeName(base: string, existingNames: readonly string[]): string {
  const taken = new Set(existingNames)
  if (!taken.has(base)) return base
  for (let suffix = 2; suffix < 1000; suffix += 1) {
    const candidate = `${base} (${suffix})`
    if (!taken.has(candidate)) return candidate
  }
  return `${base} (${Date.now()})`
}
