import { ActionIcon, Tooltip } from '@mantine/core'
import { Check, Copy } from 'lucide-react'
import { useState } from 'react'

export function JsonView({ value, label = 'JSON' }: { readonly value: unknown; readonly label?: string }) {
  const [copied, setCopied] = useState(false)
  const text = formatJson(value)
  return (
    <section className="json-view" aria-label={label}>
      <header className="json-view__header">
        <span>{label}</span>
        <Tooltip label="Copy JSON">
          <ActionIcon
            aria-label="Copy JSON"
            disabled={value === undefined}
            onClick={() => {
              void navigator.clipboard.writeText(text).then(() => {
                setCopied(true)
                window.setTimeout(() => setCopied(false), 1_200)
              })
            }}
            variant="subtle"
          >
            {copied ? <Check size={15} /> : <Copy size={15} />}
          </ActionIcon>
        </Tooltip>
      </header>
      <pre>{text}</pre>
    </section>
  )
}

function formatJson(value: unknown): string {
  if (value === undefined) return 'No response'
  try {
    return JSON.stringify(value, null, 2)
  } catch {
    return String(value)
  }
}
