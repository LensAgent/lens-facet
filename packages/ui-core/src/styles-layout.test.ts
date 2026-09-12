import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

/**
 * A grid that is also a growing flex child has more height than its rows need, and a grid's default
 * `align-content: stretch` spends that surplus by inflating every row. The file browser's listing hit
 * this: six files in a tall pane rendered as six rows an inch apart, and it got worse the moment
 * surrounding chrome was removed, because removing chrome is what creates the surplus.
 *
 * The rule can only be seen by looking at two properties at once, which is why it survived review, and
 * it degrades quietly rather than breaking, which is why nothing caught it. Any grid that grows must
 * say what its rows do: `align-content`, `grid-auto-rows` or `grid-template-rows`.
 */
const css = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'styles.css'), 'utf8')

/**
 * Grids whose one row is meant to fill the container: a two-pane split, not a list of rows. Stretch is
 * the point in both. `.session-overview__body` is declared five times in this file with three
 * different `display` values and the cascade currently lands on `display: block`, so its grid form is
 * dead as well as harmless -- that duplication is its own problem, not this one.
 */
const FILLS_BY_DESIGN = new Set(['.project-modal__body', '.session-overview__body'])

describe('growing grids', () => {
  it('pin their row sizing', () => {
    const offenders: string[] = []
    for (const match of css.matchAll(/([^{}]+)\{([^{}]*)\}/gu)) {
      const selector = match[1] ?? ''
      const body = match[2] ?? ''
      if (!/display:\s*grid/u.test(body)) continue
      if (!/\bflex:\s*[1-9]/u.test(body) && !/flex-grow:\s*[1-9]/u.test(body)) continue
      if (/align-content:|grid-auto-rows:|grid-template-rows:/u.test(body)) continue
      const name = selector.replace(/\/\*[\s\S]*?\*\//gu, '').trim().replace(/\s+/gu, ' ')
      if (FILLS_BY_DESIGN.has(name)) continue
      offenders.push(name)
    }
    expect(offenders, 'a growing grid must say what its rows do').toEqual([])
  })

  it('keeps the file listing pinned to the top', () => {
    const listing = /\.project-modal__file-list\s*\{([^}]*)\}/u.exec(css)?.[1] ?? ''
    expect(listing, 'found the listing rule').toContain('display: grid')
    expect(listing).toContain('align-content: start')
  })
})
