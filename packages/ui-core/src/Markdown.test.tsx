import { isValidElement, type ReactElement, type ReactNode } from 'react'
import { describe, expect, it } from 'vitest'
import { Markdown } from './Markdown.js'

/**
 * The parser is tested on its own; this checks the half that turns those blocks into tags, because a
 * correct parse rendered into the wrong element looks like a parser bug and is not one.
 *
 * No DOM is needed: React elements are plain objects, and `Markdown` holds no hooks, so it can be called
 * and its tree walked. That keeps a real assertion available in a package with no render harness (React
 * Testing Library is 待建立 in frontend-tech-stack.md).
 */
function tags(node: ReactNode): readonly string[] {
  const found: string[] = []
  const walk = (current: ReactNode): void => {
    if (Array.isArray(current)) { for (const child of current) walk(child) ; return }
    if (!isValidElement(current)) return
    const element = current as ReactElement<{ readonly children?: ReactNode }>
    if (typeof element.type === 'string') found.push(element.type)
    else if (typeof element.type === 'function') found.push(`<${element.type.name}>`)
    walk(element.props.children)
  }
  walk(node)
  return found
}

describe('Markdown rendering', () => {
  it('renders nothing for empty or blank input', () => {
    expect(Markdown({ source: '' })).toBeNull()
    expect(Markdown({ source: '   \n  ' })).toBeNull()
  })

  it('maps each block to its element', () => {
    const rendered = tags(Markdown({ source: '# h\n\ntext\n\n- a\n\n1. b\n\n> q\n\n---' }))
    expect(rendered).toContain('h1')
    expect(rendered).toContain('p')
    expect(rendered).toContain('ul')
    expect(rendered).toContain('ol')
    expect(rendered).toContain('li')
    expect(rendered).toContain('blockquote')
    expect(rendered).toContain('hr')
  })

  it('maps inline spans to their elements', () => {
    const rendered = tags(Markdown({ source: '**b** _i_ `c` ~~s~~ [l](https://x.test)' }))
    expect(rendered).toContain('strong')
    expect(rendered).toContain('em')
    expect(rendered).toContain('code')
    expect(rendered).toContain('del')
    expect(rendered).toContain('a')
  })

  it('renders a fenced block through the copyable code block', () => {
    // The walk stops at a component boundary without a renderer, so this asserts what `CodeBlock` is
    // handed rather than the `pre` it returns.
    const node = Markdown({ source: '```py\nx = 1\n```' })
    expect(tags(node)).toContain('<CodeBlock>')
    expect(propsOf(node, 'CodeBlock')).toMatchObject({ language: 'py', text: 'x = 1' })
  })

  it('never emits an element that could execute or inject', () => {
    // The input is model output. There is no HTML pass-through, so raw markup stays text.
    const rendered = tags(Markdown({ source: '<script>alert(1)</script>\n\n<img onerror="x">\n\n<iframe></iframe>' }))
    for (const forbidden of ['script', 'img', 'iframe']) expect(rendered, forbidden).not.toContain(forbidden)
    expect(rendered).toContain('p')
  })

  it('opens links without handing the opener to the target', () => {
    const link = findLink(Markdown({ source: '[l](https://x.test)' }))
    expect(link?.href).toBe('https://x.test')
    expect(link?.rel).toContain('noreferrer')
    expect(link?.target).toBe('_blank')
  })
})

function propsOf(node: ReactNode, componentName: string): Readonly<Record<string, unknown>> | null {
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = propsOf(child, componentName)
      if (found !== null) return found
    }
    return null
  }
  if (!isValidElement(node)) return null
  const element = node as ReactElement<{ readonly children?: ReactNode }>
  if (typeof element.type === 'function' && element.type.name === componentName) {
    return element.props as Readonly<Record<string, unknown>>
  }
  return propsOf(element.props.children, componentName)
}

function findLink(node: ReactNode): { readonly href?: string; readonly rel?: string; readonly target?: string } | null {
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findLink(child)
      if (found !== null) return found
    }
    return null
  }
  if (!isValidElement(node)) return null
  const element = node as ReactElement<{ readonly children?: ReactNode; readonly href?: string; readonly rel?: string; readonly target?: string }>
  if (element.type === 'a') return element.props
  return findLink(element.props.children)
}
