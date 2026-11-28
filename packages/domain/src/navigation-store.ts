import { createStore } from 'zustand/vanilla'
import { useStore } from 'zustand'

/**
 * Navigation and selection state for the workbench.
 *
 * Replaces the 19-value `AppView` union and eleven `useState` hooks that used to live in
 * `App.tsx`. Three reasons this is a store rather than component state:
 *
 * 1. It is serialisable, so `apps/webui` can mirror it into the URL and restore it on
 *    load. Component state cannot be deep-linked.
 * 2. Views read the slice they need instead of receiving it through props. `App.tsx`
 *    previously passed twelve props into one child.
 * 3. Transitions are single atomic actions. The old code had two near-duplicate
 *    project-switch functions, one of which existed only to dodge a stale closure over
 *    `activeProjectId`; an action reading `get()` cannot go stale.
 *
 * Lives in `domain`, not `ui-core`: `frontend-tech-stack.md` puts Zustand stores here, and
 * keeping it out of the component package means the routing layer in `apps/webui` can read it
 * without importing React components or Mantine's stylesheet. It holds no URL knowledge —
 * routing belongs to `apps/webui`.
 */

/** A destination. `task` is the workbench itself; the rest are secondary surfaces. */
export type Surface =
  | 'new' | 'task' | 'compose' | 'projects'
  | 'runtime-dashboard' | 'runtime-tasks' | 'runtime-agents' | 'runtime-calls'
  | 'runtime-history' | 'runtime-context' | 'runtime-results' | 'runtime-runtime' | 'runtime-audit'
  | 'settings-general' | 'settings-models' | 'settings-roles' | 'settings-policy'
  | 'settings-tools' | 'settings-mcp' | 'settings-lsp'
  | 'diagnostics-api' | 'diagnostics-logs'

/** Session workbench tabs. Fixed by webui-implementation.md: exactly these six. */
export type SessionTab = 'chat' | 'trace' | 'context' | 'agents' | 'runs' | 'calls'

export const SESSION_TABS: readonly SessionTab[] = ['chat', 'trace', 'context', 'agents', 'runs', 'calls']

export type SurfaceGroup = 'workbench' | 'runtime' | 'settings' | 'diagnostics'

export function surfaceGroup(surface: Surface): SurfaceGroup {
  if (surface === 'new' || surface === 'task' || surface === 'compose' || surface === 'projects') return 'workbench'
  if (surface.startsWith('runtime-')) return 'runtime'
  if (surface.startsWith('settings-')) return 'settings'
  return 'diagnostics'
}

export interface NavigationState {
  readonly surface: Surface
  readonly projectId: string | null
  /**
   * The execution environment for new work, not a navigation level:
   * session-hierarchy-requirements.md keeps the rail at three levels and treats
   * Workspace as a Project-owned selector.
   */
  readonly workspaceId: string | null
  readonly taskId: string | null
  readonly sessionId: string | null
  readonly agentId: string | null
  readonly tab: SessionTab
  readonly search: string
  readonly projectModalOpen: boolean
  readonly sidebarOpen: boolean
}

export interface NavigationActions {
  /**
   * Switches Project. Clears every selection below it, because a Task id from another
   * Project would 404 on read. Returns whether the Project actually changed so callers
   * can decide about cache eviction and SSE reconnection without re-deriving it.
   */
  selectProject: (projectId: string, options?: { readonly resetSurface?: boolean }) => boolean
  /** Selects the active Workspace, switching Project first when they differ. */
  selectWorkspace: (projectId: string, workspaceId: string) => boolean
  /** Opens a Task, optionally at a specific Session. */
  openTask: (projectId: string, taskId: string, sessionId?: string | null) => boolean
  openSession: (sessionId: string) => void
  startNewTask: () => void
  go: (surface: Surface) => void
  selectAgent: (agentId: string | null) => void
  setTab: (tab: SessionTab) => void
  setSearch: (search: string) => void
  setProjectModalOpen: (open: boolean) => void
  setSidebarOpen: (open: boolean) => void
  /** Applies external state, e.g. a URL on load or a history entry. Never re-emits. */
  hydrate: (state: Partial<NavigationState>) => void
}

const initial: NavigationState = {
  surface: 'new',
  projectId: null,
  workspaceId: null,
  taskId: null,
  sessionId: null,
  agentId: null,
  tab: 'chat',
  search: '',
  projectModalOpen: false,
  sidebarOpen: false
}

export type NavigationStore = ReturnType<typeof createNavigationStore>

export function createNavigationStore(seed: Partial<NavigationState> = {}) {
  return createStore<NavigationState & NavigationActions>((set, get) => ({
    ...initial,
    ...seed,

    selectProject: (projectId, options) => {
      const changed = get().projectId !== projectId
      if (!changed && options?.resetSurface !== true) return false
      set({
        projectId,
        ...(changed ? { workspaceId: null, taskId: null, sessionId: null, agentId: null, tab: 'chat' as const } : {}),
        ...(options?.resetSurface === true ? { surface: 'new' as const } : {}),
        sidebarOpen: false
      })
      return changed
    },

    selectWorkspace: (projectId, workspaceId) => {
      // One atomic update using the argument rather than reading the previous render's
      // closure, which is what the two old functions disagreed about.
      const changed = get().projectId !== projectId
      set({
        projectId,
        workspaceId,
        ...(changed ? { taskId: null, sessionId: null, agentId: null, tab: 'chat' as const, surface: 'new' as const } : {})
      })
      return changed
    },

    openTask: (projectId, taskId, sessionId = null) => {
      const changed = get().projectId !== projectId
      set({
        surface: 'task',
        projectId,
        taskId,
        sessionId,
        agentId: null,
        tab: 'chat',
        sidebarOpen: false,
        ...(changed ? { workspaceId: null } : {})
      })
      return changed
    },

    openSession: (sessionId) => set({ surface: 'task', sessionId, agentId: null, tab: 'chat', sidebarOpen: false }),

    startNewTask: () => set({ surface: 'compose', taskId: null, sessionId: null, agentId: null, sidebarOpen: false }),

    go: (surface) => set({ surface, sidebarOpen: false }),

    selectAgent: (agentId) => set({ agentId }),
    setTab: (tab) => set({ tab }),
    setSearch: (search) => set({ search }),
    setProjectModalOpen: (projectModalOpen) => set({ projectModalOpen }),
    setSidebarOpen: (sidebarOpen) => set({ sidebarOpen }),

    hydrate: (state) => set(state)
  }))
}

/** Process-wide store. Tests and the GUI shell may build their own with a seed. */
export const navigationStore = createNavigationStore()

export function useNavigation<T>(selector: (state: NavigationState & NavigationActions) => T): T {
  return useStore(navigationStore, selector)
}

export function navigation(): NavigationState & NavigationActions {
  return navigationStore.getState()
}
