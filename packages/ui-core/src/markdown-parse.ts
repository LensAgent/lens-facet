/**
 * Markdown for model output, parsed to a tree the renderer turns into React elements.
 *
 * Models answer in Markdown whether or not anything renders it, so the Chat was showing `###`, literal
 * backticks and `**` to the reader -- a list of findings arrived as one wall of punctuation. This exists
 * because no Markdown library can be installed here: the npm registry is unreachable from this machine,
 * so `react-markdown` and friends are not an option.
 *
 * Scope is deliberately the subset models actually emit: headings, fenced code, lists, blockquotes,
 * rules, paragraphs, and inline code/bold/italic/strikethrough/links. Anything unrecognised stays
 * literal text, which is the safe failure for a renderer whose input is untrusted -- there is no HTML
 * pass-through and no `dangerouslySetInnerHTML` anywhere, so a model cannot inject markup by writing it.
 *
 * Streaming matters to the shape of this: the parser is called on every delta with a partial document,
 * so an unterminated fence must render as a code block in progress rather than as the rest of the
 * message turning into punctuation.
 */

export type Inline =
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'code'; readonly text: string }
  | { readonly kind: 'strong'; readonly children: readonly Inline[] }
  | { readonly kind: 'emphasis'; readonly children: readonly Inline[] }
  | { readonly kind: 'strike'; readonly children: readonly Inline[] }
  | { readonly kind: 'link'; readonly href: string; readonly children: readonly Inline[] }

export type Block =
  | { readonly kind: 'paragraph'; readonly children: readonly Inline[] }
  | { readonly kind: 'heading'; readonly level: 1 | 2 | 3 | 4 | 5 | 6; readonly children: readonly Inline[] }
  | { readonly kind: 'code'; readonly language: string | null; readonly text: string; readonly closed: boolean }
  | { readonly kind: 'list'; readonly ordered: boolean; readonly items: readonly (readonly Block[])[] }
  | { readonly kind: 'quote'; readonly children: readonly Block[] }
  | { readonly kind: 'rule' }

const HEADING = /^(#{1,6})\s+(.*)$/u
const FENCE = /^\s*(?:```|~~~)\s*([\w+-]*)\s*$/u
const UNORDERED = /^(\s*)[-*+]\s+(.*)$/u
const ORDERED = /^(\s*)\d{1,9}[.)]\s+(.*)$/u
const QUOTE = /^\s*>\s?(.*)$/u
const RULE = /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/u

export function parseMarkdown(source: string): readonly Block[] {
  return parseBlocks(source.replace(/\r\n?/gu, '\n').split('\n'))
}

function parseBlocks(lines: readonly string[]): readonly Block[] {
  const blocks: Block[] = []
  let index = 0
  let paragraph: string[] = []

  const flushParagraph = (): void => {
    if (paragraph.length === 0) return
    blocks.push({ kind: 'paragraph', children: parseInline(paragraph.join('\n')) })
    paragraph = []
  }

  while (index < lines.length) {
    const line = lines[index] ?? ''

    const fence = FENCE.exec(line)
    if (fence !== null) {
      flushParagraph()
      const language = (fence[1] ?? '').length > 0 ? fence[1] ?? null : null
      const body: string[] = []
      index += 1
      let closed = false
      while (index < lines.length) {
        const current = lines[index] ?? ''
        if (FENCE.test(current)) { closed = true; index += 1; break }
        body.push(current)
        index += 1
      }
      // An unterminated fence is the normal state mid-stream, not a malformed document.
      blocks.push({ kind: 'code', language, text: body.join('\n'), closed })
      continue
    }

    if (line.trim().length === 0) { flushParagraph(); index += 1; continue }

    if (RULE.test(line)) { flushParagraph(); blocks.push({ kind: 'rule' }); index += 1; continue }

    const heading = HEADING.exec(line)
    if (heading !== null) {
      flushParagraph()
      const level = Math.min((heading[1] ?? '#').length, 6) as 1 | 2 | 3 | 4 | 5 | 6
      blocks.push({ kind: 'heading', level, children: parseInline(heading[2] ?? '') })
      index += 1
      continue
    }

    if (QUOTE.test(line)) {
      flushParagraph()
      const quoted: string[] = []
      while (index < lines.length) {
        const match = QUOTE.exec(lines[index] ?? '')
        if (match === null) break
        quoted.push(match[1] ?? '')
        index += 1
      }
      blocks.push({ kind: 'quote', children: parseBlocks(quoted) })
      continue
    }

    if (UNORDERED.test(line) || ORDERED.test(line)) {
      flushParagraph()
      const list = parseList(lines, index)
      blocks.push(list.block)
      index = list.next
      continue
    }

    paragraph.push(line)
    index += 1
  }

  flushParagraph()
  return blocks
}

/**
 * One list, from the first marker to the first line that cannot belong to it. Nesting is by indent:
 * lines indented past the marker are handed to a recursive parse, so a sub-list stays a sub-list
 * instead of collapsing into its parent's text.
 */
function parseList(lines: readonly string[], start: number): { readonly block: Block; readonly next: number } {
  const first = UNORDERED.exec(lines[start] ?? '') ?? ORDERED.exec(lines[start] ?? '')
  const ordered = UNORDERED.exec(lines[start] ?? '') === null
  const indent = (first?.[1] ?? '').length
  const items: (readonly Block[])[] = []
  let current: string[] = []
  let index = start

  const flushItem = (): void => {
    if (current.length === 0) return
    items.push(parseBlocks(current))
    current = []
  }

  while (index < lines.length) {
    const line = lines[index] ?? ''
    const marker = UNORDERED.exec(line) ?? ORDERED.exec(line)
    const markerIndent = (marker?.[1] ?? '').length
    if (marker !== null && markerIndent === indent) {
      const isOrdered = UNORDERED.exec(line) === null
      if (isOrdered !== ordered) break
      flushItem()
      current.push(marker[2] ?? '')
      index += 1
      continue
    }
    if (marker !== null && markerIndent > indent) {
      current.push(line.slice(indent))
      index += 1
      continue
    }
    // A blank line ends the list unless the next line continues an item's own indented text.
    if (line.trim().length === 0) {
      const next = lines[index + 1] ?? ''
      if (next.trim().length === 0 || leadingSpaces(next) <= indent) break
      current.push('')
      index += 1
      continue
    }
    if (leadingSpaces(line) > indent) { current.push(line.slice(indent)); index += 1; continue }
    break
  }

  flushItem()
  return { block: { kind: 'list', ordered, items }, next: index }
}

function leadingSpaces(line: string): number {
  return (/^\s*/u.exec(line)?.[0] ?? '').length
}

/**
 * Inline spans. Code is taken first and never re-scanned, so backticks protect their contents -- an
 * emphasis marker inside `a * b` is text, which is what a model writing about code means by it.
 */
export function parseInline(source: string): readonly Inline[] {
  const nodes: Inline[] = []
  let text = ''
  let index = 0

  const flushText = (): void => {
    if (text.length > 0) nodes.push({ kind: 'text', text })
    text = ''
  }

  while (index < source.length) {
    const rest = source.slice(index)

    const code = /^(`+)([\s\S]*?)\1/u.exec(rest)
    if (code !== null && (code[2] ?? '').length > 0) {
      flushText()
      nodes.push({ kind: 'code', text: (code[2] ?? '').trim() })
      index += code[0].length
      continue
    }

    const link = /^\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/u.exec(rest)
    if (link !== null && isSafeHref(link[2] ?? '')) {
      flushText()
      nodes.push({ kind: 'link', href: link[2] ?? '', children: parseInline(link[1] ?? '') })
      index += link[0].length
      continue
    }

    const wrapped = matchWrapped(rest, source[index - 1] ?? '')
    if (wrapped !== null) {
      flushText()
      nodes.push(wrapped.node)
      index += wrapped.length
      continue
    }

    text += source[index] ?? ''
    index += 1
  }

  flushText()
  return nodes
}

/** `**strong**`, `__strong__`, `*emphasis*`, `_emphasis_`, `~~strike~~`, longest marker first. */
function matchWrapped(rest: string, previous: string): { readonly node: Inline; readonly length: number } | null {
  const markers: readonly { readonly marker: string; readonly kind: 'strong' | 'emphasis' | 'strike' }[] = [
    { marker: '***', kind: 'strong' },
    { marker: '**', kind: 'strong' },
    { marker: '__', kind: 'strong' },
    { marker: '~~', kind: 'strike' },
    { marker: '*', kind: 'emphasis' },
    { marker: '_', kind: 'emphasis' }
  ]
  for (const { marker, kind } of markers) {
    if (!rest.startsWith(marker)) continue
    const end = rest.indexOf(marker, marker.length)
    if (end === -1) continue
    const inner = rest.slice(marker.length, end)
    // An unclosed marker is text, and emphasis has to contain something that is not a space.
    if (inner.trim().length === 0) continue
    // Underscores inside a word are not emphasis, per CommonMark's intraword rule -- without this,
    // `snake_case_name` renders as "snakecasename" with the middle in italics, and identifiers are
    // exactly what model output is full of. Asterisks do allow intraword emphasis.
    if (marker.startsWith('_') && (isWordCharacter(previous) || isWordCharacter(rest[end + marker.length] ?? ''))) continue
    return { node: { kind, children: parseInline(inner) }, length: end + marker.length }
  }
  return null
}

function isWordCharacter(value: string): boolean {
  return /[\p{L}\p{N}_]/u.test(value)
}

/**
 * Only schemes that cannot execute. Model output is untrusted input, and `javascript:` in a rendered
 * link is the one way this renderer could hand it control.
 */
export function isSafeHref(href: string): boolean {
  const value = href.trim().toLowerCase()
  if (value.startsWith('/') || value.startsWith('#') || value.startsWith('./') || value.startsWith('../')) return true
  return /^(?:https?|mailto):/u.test(value)
}
