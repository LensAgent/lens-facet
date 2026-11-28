import { useLayoutEffect, useRef, useState } from 'react'
import { createApp, shallowRef, type VNode } from 'vue'

// Vue owns the subtree. Updating its vnode preserves component and DOM identity.
export function VueSurface({ node, className }: { node: VNode; className?: string }) {
  const host = useRef<HTMLDivElement>(null)
  const [current] = useState(() => shallowRef(node))
  useLayoutEffect(() => { current.value = node }, [node, current])
  useLayoutEffect(() => {
    if (!host.current) return
    const app = createApp({ render: () => current.value })
    app.mount(host.current)
    return () => app.unmount()
  }, [current])
  return <div ref={host} className={className} />
}
