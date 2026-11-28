import {
  SESSION_TABS,
  navigationStore,
  type NavigationState,
  type SessionTab,
  type Surface
} from '@lens/domain'

/**
 * URL <-> navigation-store mirroring.
 *
 * `frontend-tech-stack.md` assigns routing to `apps/webui`, so this is the only place
 * that knows about URLs; `ui-core` stays shell-agnostic and remains usable by the
 * planned Tauri GUI, which has no browser history.
 *
 * Hand-written rather than a router dependency: there is exactly one canonical URL
 * shape and no nested-route, loader or blocking requirement, so a router would be about
 * 15 kB to express `/project/:id/...`. New dependencies have to justify their layer per
 * `frontend-tech-stack.md`; this one could not. Swapping a router in later stays
 * contained to this file.
 *
 * Shape:
 *   /                                        new Task, no Project resolved yet
 *   /p/:projectId                            new Task in a Project
 *   /p/:projectId/t/:taskId                  Task, no Session chosen
 *   /p/:projectId/t/:taskId/s/:sessionId     Session workbench
 *   /p/:projectId/runtime/calls              secondary surface
 *   ?w=:workspaceId                          active Workspace (a selector, not a level)
 *   ?agent=:agentId  ?tab=:tab               workbench detail
 */

const SECONDARY: ReadonlyMap<string, Surface> = new Map([
  ['compose', 'compose'],
  ['projects', 'projects'],
  ['runtime/dashboard', 'runtime-dashboard'],
  ['runtime/tasks', 'runtime-tasks'],
  ['runtime/audit', 'runtime-audit'],
  ['runtime/agents', 'runtime-agents'],
  ['runtime/calls', 'runtime-calls'],
  ['runtime/history', 'runtime-history'],
  ['runtime/context', 'runtime-context'],
  ['runtime/results', 'runtime-results'],
  ['runtime/runtime', 'runtime-runtime'],
  ['settings/general', 'settings-general'],
  ['settings/models', 'settings-models'],
  ['settings/roles', 'settings-roles'],
  ['settings/policy', 'settings-policy'],
  ['settings/tools', 'settings-tools'],
  ['settings/mcp', 'settings-mcp'],
  ['settings/lsp', 'settings-lsp'],
  ['diagnostics/api', 'diagnostics-api'],
  ['diagnostics/logs', 'diagnostics-logs']
])

const SECONDARY_PATH: ReadonlyMap<Surface, string> = new Map(
  [...SECONDARY].map(([path, surface]) => [surface, path])
)

type Routable = Pick<NavigationState, 'surface' | 'projectId' | 'workspaceId' | 'taskId' | 'sessionId' | 'agentId' | 'tab'>

export function readLocation(url: string): Partial<Routable> {
  const parsed = new URL(url, 'http://local')
  const segments = parsed.pathname.split('/').filter((segment) => segment.length > 0)
  const state: {
    surface?: Surface
    projectId?: string | null
    workspaceId?: string | null
    taskId?: string | null
    sessionId?: string | null
    agentId?: string | null
    tab?: SessionTab
  } = {}

  if (segments[0] === 'p' && segments[1] !== undefined) {
    state.projectId = decodeURIComponent(segments[1])
    const rest = segments.slice(2)
    if (rest[0] === 't' && rest[1] !== undefined) {
      state.surface = 'task'
      state.taskId = decodeURIComponent(rest[1])
      state.sessionId = rest[2] === 's' && rest[3] !== undefined ? decodeURIComponent(rest[3]) : null
    } else if (rest.length > 0) {
      // Unknown secondary paths fall back to the workbench rather than rendering blank.
      state.surface = SECONDARY.get(rest.join('/')) ?? 'new'
    } else {
      state.surface = 'new'
    }
  } else if (segments.length > 0) {
    state.surface = SECONDARY.get(segments.join('/')) ?? 'new'
  } else {
    state.surface = 'new'
  }

  const workspace = parsed.searchParams.get('w')
  if (workspace !== null && workspace.length > 0) state.workspaceId = workspace
  const agent = parsed.searchParams.get('agent')
  if (agent !== null && agent.length > 0) state.agentId = agent
  const tab = parsed.searchParams.get('tab')
  if (tab !== null && (SESSION_TABS as readonly string[]).includes(tab)) state.tab = tab as SessionTab
  return state
}

export function writeLocation(state: Routable): string {
  const path: string[] = []
  if (state.projectId !== null) path.push('p', encodeURIComponent(state.projectId))
  if (state.surface === 'task' && state.taskId !== null) {
    path.push('t', encodeURIComponent(state.taskId))
    if (state.sessionId !== null) path.push('s', encodeURIComponent(state.sessionId))
  } else if (SECONDARY_PATH.has(state.surface)) {
    const secondary = SECONDARY_PATH.get(state.surface)
    if (secondary !== undefined) path.push(...secondary.split('/'))
  }
  const query = new URLSearchParams()
  // The Workspace is carried as a query parameter, not a path segment, precisely because
  // it is an execution-environment selector and not a navigation level.
  if (state.workspaceId !== null) query.set('w', state.workspaceId)
  if (state.surface === 'task' && state.sessionId !== null) {
    if (state.agentId !== null) query.set('agent', state.agentId)
    if (state.tab !== 'chat') query.set('tab', state.tab)
  }
  const search = query.toString()
  return `/${path.join('/')}${search === '' ? '' : `?${search}`}`
}

function routable(state: NavigationState): Routable {
  return {
    surface: state.surface,
    projectId: state.projectId,
    workspaceId: state.workspaceId,
    taskId: state.taskId,
    sessionId: state.sessionId,
    agentId: state.agentId,
    tab: state.tab
  }
}

/**
 * Starts mirroring. The store is hydrated from the current URL first so a deep link or a
 * reload lands on the addressed surface, then store changes are pushed and `popstate`
 * is applied back.
 */
export function startLocationSync(): () => void {
  navigationStore.getState().hydrate(readLocation(window.location.href))

  let applying = false
  const initial = writeLocation(routable(navigationStore.getState()))
  window.history.replaceState(null, '', initial)

  const unsubscribe = navigationStore.subscribe((state, previous) => {
    if (applying) return
    const next = writeLocation(routable(state))
    if (next === writeLocation(routable(previous))) return
    // Replace rather than push when only the Workspace selector changed: choosing an
    // execution environment is not a place the Back button should have to walk through.
    const onlyWorkspace = state.workspaceId !== previous.workspaceId
      && writeLocation({ ...routable(state), workspaceId: null }) === writeLocation({ ...routable(previous), workspaceId: null })
    if (onlyWorkspace) window.history.replaceState(null, '', next)
    else window.history.pushState(null, '', next)
  })

  const onPopState = (): void => {
    applying = true
    try {
      navigationStore.getState().hydrate(readLocation(window.location.href))
    } finally {
      applying = false
    }
  }
  window.addEventListener('popstate', onPopState)

  return () => {
    unsubscribe()
    window.removeEventListener('popstate', onPopState)
  }
}
