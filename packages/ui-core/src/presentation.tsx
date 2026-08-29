import { Accordion, Badge, Center, Group, Loader, Text } from '@mantine/core'
import type { ReactNode } from 'react'

export function EmptyState({
  children,
  className,
  compact = false
}: {
  readonly children: ReactNode
  readonly className?: string | undefined
  readonly compact?: boolean | undefined
}) {
  return (
    <Center className={className} mih={compact ? undefined : 80} p={compact ? 'xs' : 'md'}>
      <Text c="dimmed" size="sm" ta="center">{children}</Text>
    </Center>
  )
}

export function LoadingState({
  children,
  className
}: {
  readonly children: ReactNode
  readonly className?: string | undefined
}) {
  return (
    <Center className={className} mih={80} p="md">
      <Group gap="xs">
        <Loader size="xs" />
        <Text c="dimmed" size="sm">{children}</Text>
      </Group>
    </Center>
  )
}

export type StatusTone = 'danger' | 'info' | 'neutral' | 'success' | 'warning'

export function StatusBadge({
  children,
  tone = 'neutral'
}: {
  readonly children: ReactNode
  readonly tone?: StatusTone | undefined
}) {
  return (
    <Badge className="status-badge" color={statusColor(tone)} size="sm" variant="light">
      {children}
    </Badge>
  )
}

export function MethodBadge({ method }: { readonly method: string }) {
  return (
    <Badge color={methodColor(method)} ff="monospace" size="sm" variant="light">
      {method}
    </Badge>
  )
}

export function Disclosure({
  children,
  defaultOpen = false,
  label,
  onOpenChange,
  open
}: {
  readonly children: ReactNode
  readonly defaultOpen?: boolean | undefined
  readonly label: ReactNode
  readonly onOpenChange?: ((open: boolean) => void) | undefined
  readonly open?: boolean | undefined
}) {
  return (
    <Accordion
      {...(open === undefined ? { defaultValue: defaultOpen ? 'content' : null } : { value: open ? 'content' : null })}
      onChange={(value) => onOpenChange?.(value === 'content')}
      variant="contained"
    >
      <Accordion.Item value="content">
        <Accordion.Control>{label}</Accordion.Control>
        <Accordion.Panel>{children}</Accordion.Panel>
      </Accordion.Item>
    </Accordion>
  )
}

function statusColor(tone: StatusTone): string {
  switch (tone) {
    case 'danger': return 'red'
    case 'info': return 'blue'
    case 'success': return 'green'
    case 'warning': return 'yellow'
    default: return 'gray'
  }
}

function methodColor(method: string): string {
  switch (method.toUpperCase()) {
    case 'GET': return 'blue'
    case 'POST': return 'green'
    case 'PUT':
    case 'PATCH': return 'yellow'
    case 'DELETE': return 'red'
    default: return 'gray'
  }
}
