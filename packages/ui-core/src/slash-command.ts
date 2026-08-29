import { useEffect, useMemo, useState } from 'react'

export interface SlashMenuItem {
  readonly id: string
  readonly label: string
  readonly description?: string
}

export interface SlashCategoryConfig {
  readonly id: string
  readonly label: string
  readonly items: readonly SlashMenuItem[]
  readonly onPick: (item: SlashMenuItem) => void
}

export interface SlashTopCommandConfig {
  readonly id: string
  readonly label: string
  readonly description: string
  /** Present for a direct action (e.g. "/provider"); absent means it opens a category (e.g. "/model"). */
  readonly action?: () => void
}

export interface SlashCommandState {
  readonly isOpen: boolean
  readonly stageLabel: string | null
  readonly items: readonly SlashMenuItem[]
  readonly activeIndex: number
  readonly setActiveIndex: (index: number) => void
  readonly select: (index: number) => void
  readonly onKeyDown: (event: { readonly key: string; readonly isComposing?: boolean; readonly keyCode?: number; readonly preventDefault: () => void }) => boolean
  readonly close: () => void
}

/**
 * Pure key-consumption decision for the slash menu, kept separate so it can be
 * unit-tested without rendering. The menu only consumes a key it will act on:
 * IME composition (`isComposing` from the native event) and an Enter with zero
 * matching items must fall through to the composer's normal handling, so text
 * that starts with "/" but matches no command can still be sent.
 */
export function consumesSlashKey(
  stage: string | null,
  key: string,
  itemCount: number,
  isComposing: boolean,
  keyCode?: number
): boolean {
  if (isComposing || keyCode === 229 || stage === null) return false
  if (key === 'ArrowDown' || key === 'ArrowUp' || key === 'Escape') return true
  if (key === 'Enter') return itemCount > 0
  return false
}

export function slashMenuBlocksSubmit(isOpen: boolean, itemCount: number): boolean {
  return isOpen && itemCount > 0
}

export function filterTopCommands(
  commands: readonly SlashTopCommandConfig[],
  needle: string
): readonly SlashTopCommandConfig[] {
  const normalizedNeedle = needle.toLowerCase()
  return commands
    .map((command, index) => ({ command, index, rank: commandMatchRank(command, normalizedNeedle) }))
    .filter((entry) => entry.rank < 3)
    .sort((left, right) => left.rank - right.rank || left.index - right.index)
    .map((entry) => entry.command)
}

/**
 * "/" command menu state machine, shared by `SessionComposer.tsx` (new session) and
 * `ChatView.tsx` (existing session), per the user's request to add an opencode-style
 * "/" menu for choosing model/provider/agent/session.
 *
 * Two stages:
 * - `'top'`: typing `/` shows the top-level commands (filtered as you keep typing).
 * - a category id (e.g. `'model'`): after picking a category command, the composer
 *   text becomes a fixed prefix (`/model `) and further typing filters that
 *   category's items live. Selecting a leaf item runs `onPick` and clears the
 *   composer back to empty — slash commands are a full line, not embedded in a
 *   longer chat message (matches the trigger regex: only fires when the composer
 *   starts with `/`).
 */
export function useSlashCommand({
  message,
  setMessage,
  topCommands,
  categories
}: {
  readonly message: string
  readonly setMessage: (value: string) => void
  readonly topCommands: readonly SlashTopCommandConfig[]
  readonly categories: readonly SlashCategoryConfig[]
}): SlashCommandState {
  const [stage, setStage] = useState<string | null>(null)
  const [activeIndex, setActiveIndex] = useState(0)

  const category = stage !== null && stage !== 'top' ? categories.find((entry) => entry.id === stage) ?? null : null

  useEffect(() => {
    if (!message.startsWith('/')) {
      setStage((current) => (current === null ? current : null))
      return
    }
    setStage((current) => {
      if (current === null) return 'top'
      if (current === 'top') return current
      const activePrefix = `/${current} `
      return message.startsWith(activePrefix) ? current : 'top'
    })
  }, [message])

  const items = useMemo<readonly SlashMenuItem[]>(() => {
    if (stage === 'top') {
      const needle = message.slice(1).toLowerCase()
      return filterTopCommands(topCommands, needle)
        .map((command) => ({ id: command.id, label: command.label, description: command.description }))
    }
    if (category !== null) {
      const prefix = `/${category.id} `
      const needle = message.startsWith(prefix) ? message.slice(prefix.length).toLowerCase() : ''
      return category.items.filter((item) => item.label.toLowerCase().includes(needle) || item.id.toLowerCase().includes(needle))
    }
    return []
  }, [stage, message, topCommands, category])

  useEffect(() => {
    setActiveIndex((current) => (items.length === 0 ? 0 : Math.min(current, items.length - 1)))
  }, [items])

  const close = (): void => {
    setStage(null)
    setActiveIndex(0)
  }

  const select = (index: number): void => {
    const item = items[index]
    if (item === undefined) return
    if (stage === 'top') {
      const command = topCommands.find((entry) => entry.id === item.id)
      if (command === undefined) return
      if (command.action !== undefined) {
        command.action()
        setMessage('')
        close()
        return
      }
      setMessage(`/${command.id} `)
      setStage(command.id)
      setActiveIndex(0)
      return
    }
    if (category !== null) {
      category.onPick(item)
      setMessage('')
      close()
    }
  }

  const onKeyDown = (event: { readonly key: string; readonly isComposing?: boolean; readonly keyCode?: number; readonly preventDefault: () => void }): boolean => {
    if (!consumesSlashKey(stage, event.key, items.length, event.isComposing === true, event.keyCode)) return false
    event.preventDefault()
    if (event.key === 'ArrowDown') {
      setActiveIndex((current) => (items.length === 0 ? 0 : (current + 1) % items.length))
      return true
    }
    if (event.key === 'ArrowUp') {
      setActiveIndex((current) => (items.length === 0 ? 0 : (current - 1 + items.length) % items.length))
      return true
    }
    if (event.key === 'Enter') {
      select(activeIndex)
      return true
    }
    if (event.key === 'Escape') {
      close()
      return true
    }
    return false
  }

  return {
    isOpen: stage !== null,
    stageLabel: category?.label ?? null,
    items,
    activeIndex,
    setActiveIndex,
    select,
    onKeyDown,
    close
  }
}

function commandMatchRank(command: SlashTopCommandConfig, needle: string): number {
  const id = command.id.toLowerCase()
  const label = command.label.toLowerCase().replace(/^\//u, '')
  if (id === needle || label === needle) return 0
  if (id.startsWith(needle) || label.startsWith(needle)) return 1
  if (id.includes(needle) || label.includes(needle)) return 2
  return 3
}
