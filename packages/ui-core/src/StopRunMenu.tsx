import { Button, Menu } from '@mantine/core'
import { Ban, ChevronDown } from 'lucide-react'

export function StopRunMenu({ disabled, label, onStop }: {
  readonly disabled: boolean
  readonly label: string
  readonly onStop: (cancelBackground: boolean) => void
}) {
  return (
    <Menu position="bottom-end">
      <Menu.Target>
        <Button color="red" disabled={disabled} leftSection={<Ban size={14} />} rightSection={<ChevronDown size={12} />} variant="subtle">
          {label}
        </Button>
      </Menu.Target>
      <Menu.Dropdown>
        <Menu.Item disabled={disabled} onClick={() => onStop(false)}>Stop run only</Menu.Item>
        <Menu.Item color="red" disabled={disabled} onClick={() => onStop(true)}>Stop run and background calls</Menu.Item>
      </Menu.Dropdown>
    </Menu>
  )
}
