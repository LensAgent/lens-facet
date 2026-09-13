// @vitest-environment happy-dom
import { MantineProvider } from '@mantine/core'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { Markdown } from './Markdown.js'

/**
 * Real DOM assertions, which this package could not make until `happy-dom` and Testing Library were
 * available. The environment is chosen per file rather than globally: the other suites are pure
 * functions and source-level guards that have no use for a DOM, and switching all of them over would
 * change how twenty-five passing files run in order to serve this one.
 *
 * What is checked is the contract the Chat depends on -- that Markdown becomes elements, that GFM
 * features a model actually emits survive, and that untrusted output cannot introduce markup or a
 * scheme that executes.
 */
function draw(source: string): void {
  render(<MantineProvider><Markdown source={source} /></MantineProvider>)
}

afterEach(cleanup)

describe('Markdown', () => {
  it('renders nothing for blank input', () => {
    // Braces, not quotes: a JSX attribute string does not process escapes, so `"\n"` would be a literal
    // backslash and an n -- which is not blank, and the guard would correctly render it.
    const { container } = render(<MantineProvider><Markdown source={'   \n '} /></MantineProvider>)
    expect(container.querySelector('.markdown')).toBeNull()
  })

  it('renders headings, emphasis and inline code as elements', () => {
    draw('## Findings\n\nthe **ruby** section uses `versions`')
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('Findings')
    expect(document.querySelector('strong')?.textContent).toBe('ruby')
    expect(document.querySelector('code')?.textContent).toBe('versions')
  })

  it('renders a GFM table, which the hand-written parser could not', () => {
    draw('| Tool | Covered |\n|---|---|\n| aws | yes |\n| ruby | no |')
    expect(screen.getByRole('table')).not.toBeNull()
    expect(screen.getAllByRole('columnheader').map((cell) => cell.textContent)).toEqual(['Tool', 'Covered'])
    expect(screen.getAllByRole('row')).toHaveLength(3)
    expect(screen.getByRole('cell', { name: 'ruby' })).not.toBeNull()
  })

  it('renders the other GFM features a model emits', () => {
    draw('- [x] done\n- [ ] todo')
    expect(screen.getAllByRole('checkbox')).toHaveLength(2)
    cleanup()
    draw('~~gone~~ and https://example.test/x')
    expect(document.querySelector('del')?.textContent).toBe('gone')
    expect(screen.getByRole('link').getAttribute('href')).toBe('https://example.test/x')
  })

  it('decodes entities instead of showing them', () => {
    draw('a &amp; b')
    expect(document.querySelector('.markdown')?.textContent).toBe('a & b')
  })

  it('gives a fenced block its language and a copy action, with the fence stripped', () => {
    draw('```python\nwalk(item)\n```')
    expect(screen.getByText('python')).not.toBeNull()
    expect(screen.getByRole('button', { name: 'Copy code' })).not.toBeNull()
    expect(document.querySelector('.markdown-code pre')?.textContent).toBe('walk(item)')
  })

  it('keeps markdown inside a fence literal', () => {
    draw('```hcl\nscripts = ["**a**", "# b"]\n```')
    expect(document.querySelector('.markdown-code pre')?.textContent).toBe('scripts = ["**a**", "# b"]')
    expect(document.querySelector('.markdown-code strong')).toBeNull()
  })

  it('does not turn raw HTML in model output into markup', () => {
    // No `rehype-raw`, deliberately. A model writing a script tag gets a script tag shown to the reader,
    // not run by them.
    draw('<script>alert(1)</script> and <img onerror="x"> and <b>b</b>')
    const markdown = document.querySelector('.markdown')
    for (const tag of ['script', 'img', 'iframe', 'b']) {
      expect(markdown?.querySelector(tag), tag).toBeNull()
    }
    expect(markdown?.textContent).toContain('alert(1)')
  })

  it('drops a link scheme that can execute', () => {
    draw('[click](javascript:alert(1))')
    // Queried as an element, not by role: react-markdown's default `urlTransform` empties the href, and
    // an anchor with no usable href is not an accessible link -- which is the point.
    const anchor = document.querySelector('.markdown a')
    expect(anchor?.getAttribute('href')).toBe('')
    expect(anchor?.textContent).toBe('click')
  })

  it('does not hand a target window the opener', () => {
    draw('[x](https://example.test)')
    const link = screen.getByRole('link')
    expect(link.getAttribute('target')).toBe('_blank')
    expect(link.getAttribute('rel')).toContain('noreferrer')
  })

  it('leaves an unterminated fence readable while it streams', () => {
    // Called on every stream delta, so a block still arriving must not turn the reply into punctuation.
    draw('before\n\n```py\nprint(1)')
    expect(document.querySelector('.markdown-code pre')?.textContent).toBe('print(1)')
    expect(screen.getByText('before')).not.toBeNull()
  })
})
