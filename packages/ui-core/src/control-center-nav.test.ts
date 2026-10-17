import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

/**
 * The Control Center shows General, Models, MCP, Audit and Advanced; everything else is folded behind
 * Advanced. Two things have to hold for that to be true in use rather than only on first paint, and
 * both fail silently -- the nav still renders, it just renders the wrong thing.
 *
 * Source-level guards: this package has no render harness (React Testing Library is 待建立 in
 * frontend-tech-stack.md).
 */
const app = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'App.tsx'), 'utf8')

function block(name: string): string {
  const start = app.indexOf(`const ${name}`)
  expect(start, `found ${name}`).toBeGreaterThan(-1)
  return app.slice(start, app.indexOf('\n]', start))
}

describe('control center nav', () => {
  it('places Audit directly below MCP in the primary sections', () => {
    const primary = block('PRIMARY_ITEMS')
    expect([...primary.matchAll(/id: '([\w-]+)'/gu)].map((match) => match[1]))
      .toEqual(['settings-general', 'settings-models', 'settings-mcp', 'runtime-audit'])
  })

  it('opens on a primary section', () => {
    // The Control Center used to open on the Runtime Dashboard, which is now behind Advanced. Opening
    // there would unfold Advanced every time and leave the four-entry nav unreachable in practice --
    // the fold would exist and never be seen.
    const home = /const CONTROL_CENTER_HOME: Surface = '([\w-]+)'/u.exec(app)?.[1] ?? ''
    expect(block('PRIMARY_ITEMS')).toContain(`id: '${home}'`)
    expect(app, 'nothing still opens the Dashboard by default').not.toContain("view : 'runtime-dashboard'")
  })

  it('reveals the section holding the current view', () => {
    // A deep link to /diagnostics/logs, or a Back that returns where the reader was, would otherwise
    // render a page whose own nav entry is folded away, with no entry looking current.
    expect(app).toContain('preferences.advancedNavOpen || ADVANCED_SURFACES.has(activeView)')
  })

  it('folds every other section away without dropping one', () => {
    const advanced = block('ADVANCED_GROUPS')
    const ids = [...advanced.matchAll(/id: '([\w-]+)'/gu)].map((match) => match[1])
    for (const surface of [
      'runtime-dashboard', 'runtime-tasks', 'runtime-agents', 'runtime-calls', 'runtime-history',
      'runtime-context', 'runtime-results', 'runtime-runtime', 'settings-roles', 'settings-policy',
      'settings-tools', 'settings-lsp', 'diagnostics-api', 'diagnostics-logs'
    ]) {
      expect(ids, surface).toContain(surface)
    }
    // Kept under their headings rather than flattened: the point is to fold the depth away, not to
    // lose the grouping once it is unfolded.
    expect(ids).toContain('runtime')
    expect(ids).toContain('diagnostics')
  })
})
