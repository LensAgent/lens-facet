import { createContext, useContext, useLayoutEffect, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { createApp, h, shallowRef } from 'vue'
import WorkspaceFrame from './WorkspaceFrame.vue'
import type { Messages } from './messages.js'
import type { Surface } from '@lens/domain'

export interface WorkspaceControls {
  t: Messages
  view: Surface
  phase: string
  connected: boolean
  home: () => void
  projects: () => void
  settings: () => void
}

type Regions = { content: HTMLElement; device: HTMLElement }
interface LayoutHost extends Regions {
  publish: (controls: WorkspaceControls) => void
}
export const WorkspaceHost = createContext<LayoutHost | null>(null)

export function mountWorkspace(element: HTMLElement, mountPanels: (host: LayoutHost) => () => void) {
  const model = shallowRef<WorkspaceControls | null>(null)
  let disposePanels: (() => void) | undefined
  const app = createApp({
    render: () => h(WorkspaceFrame, { model: model.value, onReady: (regions: Regions) => {
      disposePanels = mountPanels({ ...regions, publish: controls => { model.value = controls } })
    } })
  })
  app.mount(element)
  return () => { disposePanels?.(); app.unmount() }
}

export function WorkspaceLayout({ controls, device, children }: {
  controls: WorkspaceControls; device: ReactNode; children: ReactNode
}) {
  const host = useContext(WorkspaceHost)
  if (!host) throw new Error('Workspace host is missing.')
  useLayoutEffect(() => { host.publish(controls) }, [host, controls])
  return <>{createPortal(device, host.device)}{children}</>
}
