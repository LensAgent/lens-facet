import { describe, expect, it } from 'vitest'
import { isSafeHref, parseInline, parseMarkdown } from './markdown-parse.js'

/**
 * The Chat showed model output as the punctuation it was written with -- `###`, literal backticks, `**`
 * -- so a list of findings arrived as one wall of text. This parser exists because the npm registry is
 * unreachable from this machine and no Markdown library can be installed.
 *
 * Written as tests rather than trusted by eye because a hand-rolled parser fails quietly: it does not
 * throw, it renders something slightly wrong, and the reader cannot tell whether the model wrote it that
 * way or the renderer mangled it.
 */
describe('markdown blocks', () => {
  it('reads headings at every level and stops at six', () => {
    expect(parseMarkdown('# a')).toEqual([{ kind: 'heading', level: 1, children: [{ kind: 'text', text: 'a' }] }])
    expect(parseMarkdown('###### a')[0]).toMatchObject({ level: 6 })
    // Seven or more hashes is not a heading at all, per CommonMark -- it is a paragraph.
    expect(parseMarkdown('####### a')[0]).toMatchObject({ kind: 'paragraph' })
  })

  it('does not treat a bare # or a mid-line # as a heading', () => {
    expect(parseMarkdown('#nospace')[0]).toMatchObject({ kind: 'paragraph' })
    expect(parseMarkdown('issue #12 is open')[0]).toMatchObject({ kind: 'paragraph' })
  })

  it('keeps a fenced block verbatim, including markdown inside it', () => {
    const blocks = parseMarkdown('```hcl\nscripts = ["**a**", "# b"]\n```')
    expect(blocks).toEqual([{ kind: 'code', language: 'hcl', text: 'scripts = ["**a**", "# b"]', closed: true }])
  })

  it('renders an unterminated fence as a block still arriving', () => {
    // The parser runs on every stream delta. Waiting for the closing fence would turn the rest of a
    // reply into punctuation for as long as the block took to arrive.
    const blocks = parseMarkdown('text\n\n```py\nprint(1)')
    expect(blocks[1]).toEqual({ kind: 'code', language: 'py', text: 'print(1)', closed: false })
  })

  it('groups list items and separates adjacent lists of different kinds', () => {
    const blocks = parseMarkdown('- a\n- b\n\n1. c\n2. d')
    expect(blocks).toHaveLength(2)
    expect(blocks[0]).toMatchObject({ kind: 'list', ordered: false })
    expect(blocks[1]).toMatchObject({ kind: 'list', ordered: true })
    expect((blocks[0] as unknown as { items: unknown[] }).items).toHaveLength(2)
  })

  it('nests an indented list inside its parent item', () => {
    const blocks = parseMarkdown('- a\n  - b\n- c')
    const list = blocks[0] as { readonly items: readonly (readonly { readonly kind: string }[])[] }
    expect(list.items).toHaveLength(2)
    expect(list.items[0]?.[1]).toMatchObject({ kind: 'list' })
  })

  it('reads a quote as blocks, not as text starting with an angle bracket', () => {
    const blocks = parseMarkdown('> # inside\n> body')
    expect(blocks[0]).toMatchObject({ kind: 'quote' })
    expect((blocks[0] as unknown as { children: { kind: string }[] }).children[0]).toMatchObject({ kind: 'heading' })
  })

  it('separates paragraphs on blank lines and keeps soft wraps together', () => {
    const blocks = parseMarkdown('one\ntwo\n\nthree')
    expect(blocks).toHaveLength(2)
    expect(blocks[0]).toMatchObject({ children: [{ kind: 'text', text: 'one\ntwo' }] })
  })

  it('reads a horizontal rule', () => {
    expect(parseMarkdown('---')).toEqual([{ kind: 'rule' }])
  })
})

describe('markdown inline', () => {
  it('reads code, bold, italic, strikethrough and links', () => {
    expect(parseInline('`a`')).toEqual([{ kind: 'code', text: 'a' }])
    expect(parseInline('**a**')).toEqual([{ kind: 'strong', children: [{ kind: 'text', text: 'a' }] }])
    expect(parseInline('_a_')).toEqual([{ kind: 'emphasis', children: [{ kind: 'text', text: 'a' }] }])
    expect(parseInline('~~a~~')).toEqual([{ kind: 'strike', children: [{ kind: 'text', text: 'a' }] }])
    expect(parseInline('[a](https://x.test)')).toEqual([
      { kind: 'link', href: 'https://x.test', children: [{ kind: 'text', text: 'a' }] }
    ])
  })

  it('lets code protect its contents from every other marker', () => {
    // A model writing about code writes `a * b` and means it literally.
    expect(parseInline('`a * b`')).toEqual([{ kind: 'code', text: 'a * b' }])
    expect(parseInline('`**not bold**`')).toEqual([{ kind: 'code', text: '**not bold**' }])
  })

  it('leaves an unclosed or empty marker as text', () => {
    expect(parseInline('2 * 3 = 6')).toEqual([{ kind: 'text', text: '2 * 3 = 6' }])
    expect(parseInline('a ** b')).toEqual([{ kind: 'text', text: 'a ** b' }])
    expect(parseInline('snake_case_name')).toEqual([{ kind: 'text', text: 'snake_case_name' }])
  })

  it('prefers the longer marker so bold does not read as nested italic', () => {
    expect(parseInline('**a**')[0]).toMatchObject({ kind: 'strong' })
  })

  it('nests markers', () => {
    expect(parseInline('**bold with `code`**')).toEqual([{
      kind: 'strong',
      children: [{ kind: 'text', text: 'bold with ' }, { kind: 'code', text: 'code' }]
    }])
  })
})

describe('link safety', () => {
  it('refuses a scheme that can execute', () => {
    // Model output is untrusted input, and a rendered link is the one place it could take control.
    for (const href of ['javascript:alert(1)', 'JavaScript:alert(1)', 'data:text/html,<script>', 'vbscript:x']) {
      expect(isSafeHref(href), href).toBe(false)
    }
    expect(parseInline('[x](javascript:alert(1))')).toEqual([{ kind: 'text', text: '[x](javascript:alert(1))' }])
  })

  it('allows the schemes a reply legitimately uses', () => {
    for (const href of ['https://x.test', 'http://x.test', 'mailto:a@x.test', '/local', '#anchor', './rel']) {
      expect(isSafeHref(href), href).toBe(true)
    }
  })
})
