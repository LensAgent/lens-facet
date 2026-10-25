export const CHAT_WINDOW_SIZE = 100
export const CHAT_WINDOW_SHIFT = 50

/** A stable first-item identity keeps a reader's older window still as messages arrive. */
export function messageWindow<T extends { readonly context_item_id: string }>(items: readonly T[], firstId: string | null, showAll: boolean) {
  const found = firstId === null ? -1 : items.findIndex(item => item.context_item_id === firstId)
  const start = showAll ? 0 : found < 0 ? Math.max(0, items.length - CHAT_WINDOW_SIZE) : found
  const end = showAll ? items.length : Math.min(items.length, start + CHAT_WINDOW_SIZE)
  return { items: items.slice(start, end), start, end, earlier: start > 0, later: end < items.length }
}

export interface MessageScrollAnchor { readonly id: string; readonly offset: number }

export function captureMessageAnchor(container: HTMLElement): MessageScrollAnchor | null {
  const top = container.getBoundingClientRect().top
  const item = [...container.querySelectorAll<HTMLElement>('[data-context-item-id]')]
    .find(node => node.getBoundingClientRect().bottom > top)
  return item === undefined ? null : { id: item.dataset.contextItemId as string, offset: item.getBoundingClientRect().top - top }
}

export function restoreMessageAnchor(container: HTMLElement, anchor: MessageScrollAnchor | null): boolean {
  if (anchor === null) return false
  const item = [...container.querySelectorAll<HTMLElement>('[data-context-item-id]')]
    .find(node => node.dataset.contextItemId === anchor.id)
  if (item === undefined) return false
  container.scrollTop += item.getBoundingClientRect().top - container.getBoundingClientRect().top - anchor.offset
  return true
}
