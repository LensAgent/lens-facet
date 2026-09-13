import { CopyButton, Tooltip, UnstyledButton } from '@mantine/core'
import { Check, Copy } from 'lucide-react'
import { isValidElement, type ReactElement, type ReactNode } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'

/**
 * Renders model output as elements rather than as the punctuation it was written with.
 *
 * This replaced a hand-written parser, which existed only because the npm registry was unreachable from
 * the machine at the time. The subset it covered was the subset I thought of: GFM tables came out as rows
 * of `|`, task lists as literal `[x]`, bare URLs as text, `&amp;` as `&amp;`. Displaying model output is
 * this view's whole job, so the long tail of "the model wrote valid Markdown and the reader saw
 * punctuation" is core behaviour, not polish -- `remark-gfm` gets it right by construction.
 *
 * Security posture is unchanged and deliberate. No `rehype-raw`, so raw HTML in model output stays text
 * rather than becoming markup. `urlTransform` is left at react-markdown's default, which strips schemes
 * that can execute; both are asserted in the tests rather than assumed.
 */
export function Markdown({ source }: { readonly source: string }) {
  if (source.trim().length === 0) return null
  return (
    <div className="markdown">
      <ReactMarkdown
        components={{
          // A fenced block is overridden at `pre`, not at `code`: `code` also renders inline spans, and
          // replacing it puts a block wrapper inside the `pre` react-markdown has already opened.
          pre: ({ children }) => <CodeBlock>{children}</CodeBlock>,
          // Model output is untrusted, and a link that keeps its opener hands the target a window
          // reference it has no reason to hold.
          a: ({ href, children }) => <a href={href} rel="noreferrer noopener" target="_blank">{children}</a>
        }}
        remarkPlugins={[remarkGfm]}
      >
        {source}
      </ReactMarkdown>
    </div>
  )
}

/**
 * A code block is the one thing in a reply a reader wants out of the page and into an editor, so it
 * carries its own copy action rather than making them select across the wrapping. The language and the
 * text come off the `code` child react-markdown put inside the `pre`.
 */
function CodeBlock({ children }: { readonly children?: ReactNode }) {
  const code = codeChild(children)
  const text = typeof code?.props.children === 'string' ? code.props.children.replace(/\n$/u, '') : ''
  const language = /language-([\w+-]+)/u.exec(code?.props.className ?? '')?.[1] ?? 'text'
  return (
    <div className="markdown-code">
      <header>
        <span>{language}</span>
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

function codeChild(children: ReactNode): ReactElement<{ readonly children?: ReactNode; readonly className?: string }> | null {
  const nodes = Array.isArray(children) ? children : [children]
  for (const node of nodes) {
    if (isValidElement(node) && node.type === 'code') {
      return node as ReactElement<{ readonly children?: ReactNode; readonly className?: string }>
    }
  }
  return null
}
