import { VueSurface } from './VueSurface.js'
import { useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { h } from 'vue'
import WorkspaceFrame from './WorkspaceFrame.vue'
import type { Messages } from './messages.js'

export type ArchiveMode = 'active' | 'archived' | 'all'
export interface WorkspaceControls {
  t: Messages
  sidebarWidth: number
  open: boolean
  search: string
  archive: ArchiveMode
  canCreate: boolean
  projectName: string | null
  page: string
  setOpen: (open: boolean) => void
  setSearch: (query: string) => void
  setArchive: (mode: ArchiveMode) => void
  createProject: () => void
  newTask: () => void
  showSettings: () => void
}

type Regions = { tree: HTMLElement; footer: HTMLElement; content: HTMLElement }

// Portals keep the query client, error boundary and Mantine context shared by all feature panels.
export function WorkspaceLayout({ controls, tree, footer, children }: {
  controls: WorkspaceControls
  tree: ReactNode
  footer: ReactNode
  children: ReactNode
}) {
  const [regions, setRegions] = useState<Regions | null>(null)
  return <>
    <VueSurface node={h(WorkspaceFrame, { model: controls, onReady: setRegions })} />
    {regions && createPortal(tree, regions.tree)}
    {regions && createPortal(footer, regions.footer)}
    {regions && createPortal(children, regions.content)}
  </>
}
