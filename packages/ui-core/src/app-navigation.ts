import {
  Activity,
  BookOpen,
  Braces,
  Code2,
  Cpu,
  Gauge,
  History,
  Inbox,
  LayoutDashboard,
  ListChecks,
  Plug,
  ScrollText,
  ShieldCheck,
  SlidersHorizontal,
  UserRound,
  Users,
  Wrench
} from 'lucide-react'
import type { SessionTab } from './SessionSidePanel.js'

export type AppView =
  | 'new' | 'dashboard' | 'task' | 'tasks' | 'calls' | 'history' | 'context'
  | 'agents' | 'results' | 'runtime' | 'api'
  | 'general' | 'models' | 'roles' | 'policy' | 'tools' | 'mcp' | 'lsp' | 'logs'

export type NavItem = { readonly icon: typeof Activity; readonly id: AppView; readonly label: string }
export type NavGroup = { readonly id: string; readonly label: string; readonly items: readonly NavItem[] }

export const NAV_GROUPS: readonly NavGroup[] = [
  {
    id: 'runtime',
    label: 'Runtime',
    items: [
      { icon: LayoutDashboard, id: 'dashboard', label: 'Dashboard' },
      { icon: ListChecks, id: 'tasks', label: 'Tasks' },
      { icon: Users, id: 'agents', label: 'Agents' },
      { icon: Activity, id: 'calls', label: 'Calls' },
      { icon: History, id: 'history', label: 'History' },
      { icon: Braces, id: 'context', label: 'Context' },
      { icon: Inbox, id: 'results', label: 'Results' },
      { icon: Gauge, id: 'runtime', label: 'Runtime' }
    ]
  },
  {
    id: 'settings',
    label: 'Settings',
    items: [
      { icon: SlidersHorizontal, id: 'general', label: 'General' },
      { icon: Cpu, id: 'models', label: 'Models' },
      { icon: UserRound, id: 'roles', label: 'Runtime Roles' },
      { icon: ShieldCheck, id: 'policy', label: 'Policy' },
      { icon: Wrench, id: 'tools', label: 'Tools' },
      { icon: Plug, id: 'mcp', label: 'MCP' },
      { icon: Code2, id: 'lsp', label: 'LSP' }
    ]
  },
  {
    id: 'diagnostics',
    label: 'Diagnostics',
    items: [
      { icon: BookOpen, id: 'api', label: 'APIs' },
      { icon: ScrollText, id: 'logs', label: 'Logs' }
    ]
  }
]

export interface AppNavigationState {
  readonly selectedProjectId: string | null
  readonly selectedWorkspaceId: string | null
  readonly selectedTaskId: string | null
  readonly selectedSessionId: string | null
  readonly selectedAgentId: string | null
  readonly sessionTab: SessionTab
  readonly view: AppView
}

export type AppNavigationAction =
  | { readonly type: 'navigate'; readonly view: AppView }
  | { readonly type: 'project'; readonly projectId: string; readonly resetNavigation: boolean }
  | { readonly type: 'workspace'; readonly workspaceId: string | null }
  | { readonly type: 'task'; readonly taskId: string; readonly sessionId: string | null }
  | { readonly type: 'agent'; readonly agentId: string | null }
  | { readonly type: 'tab'; readonly tab: SessionTab }
  | { readonly type: 'new-task' }

export function initialAppNavigation(selectedProjectId: string | null): AppNavigationState {
  return {
    selectedProjectId,
    selectedWorkspaceId: null,
    selectedTaskId: null,
    selectedSessionId: null,
    selectedAgentId: null,
    sessionTab: 'chat',
    view: 'new'
  }
}

export function appNavigationReducer(
  state: AppNavigationState,
  action: AppNavigationAction
): AppNavigationState {
  switch (action.type) {
    case 'navigate':
      return { ...state, view: action.view }
    case 'project':
      return {
        ...state,
        selectedProjectId: action.projectId,
        selectedWorkspaceId: null,
        selectedTaskId: null,
        selectedSessionId: null,
        selectedAgentId: null,
        sessionTab: 'chat',
        view: action.resetNavigation ? 'new' : state.view
      }
    case 'workspace':
      return state.selectedWorkspaceId === action.workspaceId
        ? state
        : { ...state, selectedWorkspaceId: action.workspaceId }
    case 'task':
      return {
        ...state,
        selectedTaskId: action.taskId,
        selectedSessionId: action.sessionId,
        selectedAgentId: null,
        sessionTab: 'chat',
        view: 'task'
      }
    case 'agent':
      return { ...state, selectedAgentId: action.agentId }
    case 'tab':
      return { ...state, sessionTab: action.tab }
    case 'new-task':
      return {
        ...state,
        selectedTaskId: null,
        selectedSessionId: null,
        selectedAgentId: null,
        sessionTab: 'chat',
        view: 'new'
      }
  }
}

export function isControlCenterView(view: AppView): boolean {
  return view !== 'new' && view !== 'task'
}
