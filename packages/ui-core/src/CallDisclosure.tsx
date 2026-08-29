import { useState, type ReactNode } from 'react'
import { callUiStateStore } from './call-ui-state.js'
import { Disclosure } from './presentation.js'

export function CallDisclosure({
  callId,
  children,
  defaultOpen = false,
  disclosureId,
  label
}: {
  readonly callId: string
  readonly children: ReactNode
  readonly defaultOpen?: boolean
  readonly disclosureId: string
  readonly label: ReactNode
}) {
  const [open, setOpen] = useState(() => callUiStateStore.disclosure(callId, disclosureId, defaultOpen))
  return (
    <Disclosure
      label={label}
      onOpenChange={(nextOpen) => {
        callUiStateStore.setDisclosure(callId, disclosureId, nextOpen)
        setOpen(nextOpen)
      }}
      open={open}
    >
      {children}
    </Disclosure>
  )
}
