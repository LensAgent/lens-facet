import type { SlashMenuItem } from './slash-command.js'
import { UnstyledButton } from '@mantine/core'

export function SlashMenu({
  items,
  activeIndex,
  stageLabel,
  onHover,
  onSelect
}: {
  readonly items: readonly SlashMenuItem[]
  readonly activeIndex: number
  readonly stageLabel: string | null
  readonly onHover: (index: number) => void
  readonly onSelect: (index: number) => void
}) {
  return (
    <div className="slash-menu" role="listbox" aria-label={stageLabel ?? 'Commands'}>
      {stageLabel !== null && <div className="slash-menu__stage">{stageLabel}</div>}
      {items.length === 0 && <div className="slash-menu__empty">No matches.</div>}
      {items.map((item, index) => (
        <UnstyledButton
          key={item.id}
          className={index === activeIndex ? 'slash-menu__item is-active' : 'slash-menu__item'}
          onMouseEnter={() => onHover(index)}
          onClick={() => onSelect(index)}
        >
          <strong>{item.label}</strong>
          {item.description !== undefined && <span>{item.description}</span>}
        </UnstyledButton>
      ))}
    </div>
  )
}
