import { CopyButton, Tooltip, UnstyledButton } from '@mantine/core'
import { Check, Copy } from 'lucide-react'
import type { ReactNode } from 'react'
import { parseMarkdown, type Block, type Inline } from './markdown-parse.js'

/**
 * Renders model output as elements rather than as the punctuation it was written with.
 *
 * Everything is a React element; there is no HTML pass-through and no `dangerouslySetInnerHTML`, so a
 * model cannot inject markup by writing it. Link schemes are filtered in the parser for the same
 * reason.
 */
export function Markdown({ source }: { readonly source: string }) {
  if (source.trim().length === 0) return null
  return <div className="markdown">{parseMarkdown(source).map((block, index) => renderBlock(block, index))}</div>
}

function renderBlock(block: Block, key: number): ReactNode {
  if (block.kind === 'paragraph') return <p key={key}>{renderInline(block.children)}</p>
  if (block.kind === 'rule') return <hr key={key} />
  if (block.kind === 'quote') return <blockquote key={key}>{block.children.map((child, index) => renderBlock(child, index))}</blockquote>
  if (block.kind === 'heading') {
    const children = renderInline(block.children)
    if (block.level === 1) return <h1 key={key}>{children}</h1>
    if (block.level === 2) return <h2 key={key}>{children}</h2>
    if (block.level === 3) return <h3 key={key}>{children}</h3>
    if (block.level === 4) return <h4 key={key}>{children}</h4>
    if (block.level === 5) return <h5 key={key}>{children}</h5>
    return <h6 key={key}>{children}</h6>
  }
  if (block.kind === 'code') return <CodeBlock key={key} language={block.language} text={block.text} />
  const items = block.items.map((item, index) => (
    <li key={index}>{item.map((child, childIndex) => renderBlock(child, childIndex))}</li>
  ))
  return block.ordered ? <ol key={key}>{items}</ol> : <ul key={key}>{items}</ul>
}

/**
 * A code block is the one thing in a reply a reader wants out of the page and into an editor, so it
 * carries its own copy action rather than making them select across the wrapping.
 */
function CodeBlock({ language, text }: { readonly language: string | null; readonly text: string }) {
  return (
    <div className="markdown-code">
      <header>
        <span>{language ?? 'text'}</span>
        <CopyButton value={text}>
          {({ copied, copy }) => (
            <Tooltip label={copied ? 'Copied' : 'Copy'}>
              <UnstyledButton aria-label="Copy code" className="markdown-code__copy" onClick={copy} type="button">
                {copied ? <Check size={13} /> : <Copy size={13} />}
              </UnstyledButton>
            </Tooltip>
          )}
        </CopyButton>
      </header>
      <pre><code>{text}</code></pre>
    </div>
  )
}

function renderInline(nodes: readonly Inline[]): ReactNode {
  return nodes.map((node, index) => {
    if (node.kind === 'text') return node.text
    if (node.kind === 'code') return <code key={index}>{node.text}</code>
    if (node.kind === 'strong') return <strong key={index}>{renderInline(node.children)}</strong>
    if (node.kind === 'emphasis') return <em key={index}>{renderInline(node.children)}</em>
    if (node.kind === 'strike') return <del key={index}>{renderInline(node.children)}</del>
    return (
      <a href={node.href} key={index} rel="noreferrer noopener" target="_blank">
        {renderInline(node.children)}
      </a>
    )
  })
}
