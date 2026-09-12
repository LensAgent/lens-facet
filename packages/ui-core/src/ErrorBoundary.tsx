import { Component, type ErrorInfo, type ReactNode } from 'react'

/**
 * Renders the failure instead of unmounting to a blank page.
 *
 * React discards the whole tree when a render or effect throws, so without a boundary the
 * window goes empty and the only record is a console entry nobody is looking at. That is
 * indistinguishable from a styling fault, a connection fault or a crash, and it makes a
 * report like "it appears then disappears" impossible to act on.
 *
 * This is deliberately plain: no Mantine, no tokens, no imports that could themselves be the
 * thing that failed. Inline styles only, so it renders even when the theme layer is broken.
 */
interface State {
  readonly error: Error | null
  readonly componentStack: string | null
}

export class ErrorBoundary extends Component<{
  readonly children: ReactNode
  /**
   * What the boundary is standing in for. `app` fills the viewport, because when the whole tree is
   * gone there is nothing else on screen. `panel` sizes to its container instead: a boundary around one
   * inspector has the rail, the Session and the composer still rendered around it, and claiming the
   * viewport would hide the parts that are working.
   */
  readonly scope?: 'app' | 'panel'
}, State> {
  override state: State = { error: null, componentStack: null }

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { error }
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    this.setState({ error, componentStack: info.componentStack ?? null })
    // Keep the console record too; the visible panel is for whoever is looking at the window.
    console.error('Facet render failed', error, info.componentStack)
  }

  override render(): ReactNode {
    const { error, componentStack } = this.state
    if (error === null) return this.props.children
    const panel = this.props.scope === 'panel'
    return (
      <div style={{ padding: panel ? '1rem' : '1.5rem', font: '13px/1.5 ui-monospace, monospace', color: '#f4f4f5', background: '#18181b', borderRadius: panel ? 6 : 0, ...(panel ? { height: '100%' } : { minHeight: '100dvh' }), overflow: 'auto' }}>
        <h1 style={{ font: '600 15px/1.4 system-ui, sans-serif', margin: '0 0 0.75rem' }}>
          {panel ? 'This panel failed to render' : 'The interface failed to render'}
        </h1>
        <p style={{ margin: '0 0 1rem', color: '#a1a1aa' }}>
          {panel
            ? 'The rest of the Session is unaffected. The error is below.'
            : 'The tree was discarded, which is why the window went blank. The error is below.'}
        </p>
        <pre style={{ margin: '0 0 1rem', padding: '0.75rem', background: '#27272a', borderRadius: 4, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
          {error.name}: {error.message}
        </pre>
        {error.stack !== undefined && (
          <details open>
            <summary style={{ cursor: 'pointer', color: '#a1a1aa' }}>Stack</summary>
            <pre style={{ padding: '0.75rem', background: '#27272a', borderRadius: 4, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{error.stack}</pre>
          </details>
        )}
        {componentStack !== null && (
          <details>
            <summary style={{ cursor: 'pointer', color: '#a1a1aa' }}>Component stack</summary>
            <pre style={{ padding: '0.75rem', background: '#27272a', borderRadius: 4, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{componentStack}</pre>
          </details>
        )}
      </div>
    )
  }
}
