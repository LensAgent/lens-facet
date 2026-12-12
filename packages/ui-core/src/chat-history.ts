import type { ContextItemSummary, Page } from '@lens/contracts-types'

export function isRuntimeSnapshot(metadata: unknown): boolean {
  return typeof metadata === 'object' && metadata !== null && 'purpose' in metadata && metadata.purpose === 'runtime_context'
}

export function isChatMessage(item: ContextItemSummary): boolean {
  return item.kind === 'message' && item.visible && !isRuntimeSnapshot(item.metadata)
}

/** First CTX-01 page size for Chat — the live window at the end of the conversation. */
export const CHAT_CONTEXT_PAGE_SIZE = 100
export const MESSAGE_BATCH_SIZE = 1_000

export function batchMessageIds(messageIds: readonly string[]): readonly (readonly string[])[] {
  const uniqueIds = [...new Set(messageIds)]
  const batches: string[][] = []
  for (let start = 0; start < uniqueIds.length; start += MESSAGE_BATCH_SIZE) {
    batches.push(uniqueIds.slice(start, start + MESSAGE_BATCH_SIZE))
  }
  return batches
}

/**
 * CTX-01 with `direction: 'backward'` returns the newest window first: the first
 * page holds the newest items and each page's items are sorted descending by
 * `[ordinal, context_item_id]` (frontend-api-requirements.md §CTX-01). Chat
 * displays oldest-first, so flatten the pages in reverse page order, reversing
 * each page's items. `next_cursor` of a backward page points further into the
 * past, which is what "Load earlier messages" follows.
 */
export function orderContextPagesAscending<T>(pages: readonly Page<T>[]): T[] {
  const ordered: T[] = []
  for (let pageIndex = pages.length - 1; pageIndex >= 0; pageIndex -= 1) {
    const items = pages[pageIndex]?.items ?? []
    for (let itemIndex = items.length - 1; itemIndex >= 0; itemIndex -= 1) {
      const item = items[itemIndex]
      if (item !== undefined) ordered.push(item)
    }
  }
  return ordered
}
