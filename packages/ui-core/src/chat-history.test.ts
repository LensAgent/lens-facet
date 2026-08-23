import type { Page } from '@lens/contracts-types'
import { describe, expect, it } from 'vitest'
import { batchMessageIds, MESSAGE_BATCH_SIZE, orderContextPagesAscending } from './chat-history.js'
import { isNearBottom } from './chat-scroll.js'

describe('Chat history', () => {
  it('orders backward pages from the oldest item to the newest item', () => {
    const newest = page([6, 5, 4], 'older-1')
    const older = page([3, 2, 1], null)

    expect(orderContextPagesAscending([newest, older])).toEqual([1, 2, 3, 4, 5, 6])
  })

  it('deduplicates Message ids and respects the CORE-06 batch limit', () => {
    const ids = Array.from({ length: MESSAGE_BATCH_SIZE + 1 }, (_, index) => `message:${index}`)
    const batches = batchMessageIds([...ids, ids[0] ?? ''])

    expect(batches).toHaveLength(2)
    expect(batches[0]).toHaveLength(MESSAGE_BATCH_SIZE)
    expect(batches[1]).toEqual([`message:${MESSAGE_BATCH_SIZE}`])
  })

  it('does not create a CORE-06 batch when a Context page has no Messages', () => {
    expect(batchMessageIds([])).toEqual([])
  })
})

describe('Chat scrolling', () => {
  it('sticks only while the viewport is within the bottom threshold', () => {
    expect(isNearBottom(620, 300, 1_000)).toBe(true)
    expect(isNearBottom(619, 300, 1_000)).toBe(false)
    expect(isNearBottom(0, 400, 300)).toBe(true)
  })
})

function page(items: readonly number[], nextCursor: string | null): Page<number> {
  return { items, next_cursor: nextCursor, collection_revision: '1' }
}
