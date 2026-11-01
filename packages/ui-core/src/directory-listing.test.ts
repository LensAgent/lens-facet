import { describe, expect, it } from 'vitest'
import { appendDirectoryPage } from './directory-listing.js'

describe('directory pages', () => {
  it('joins split names across byte pages and keeps hidden and empty directories', () => {
    const first = appendDirectoryPage({ kind: 'directory', content: '.agents/\nlong', offset: 0, next_offset: 13,
      size_bytes: 23, total_entries: 2, eof: false }, null, false)
    expect(first?.entries).toEqual([{ name: '.agents', directory: true }])
    const second = appendDirectoryPage({ kind: 'directory', content: '-name.txt\n', offset: 13, next_offset: 23,
      size_bytes: 23, total_entries: 2, eof: true }, first, false)
    expect(second?.entries).toEqual([{ name: '.agents', directory: true }, { name: 'long-name.txt', directory: false }])
    expect(second?.eof).toBe(true)
    expect(appendDirectoryPage({ kind: 'directory', content: '', offset: 0, next_offset: 0,
      size_bytes: 0, total_entries: 0, eof: true }, null, false)?.entries).toEqual([])
  })

  it('rejects changed, ambiguous, invalid or non-advancing pages', () => {
    const first = appendDirectoryPage({ kind: 'directory', content: 'one\n', offset: 0, next_offset: 4,
      size_bytes: 8, total_entries: 2, eof: false }, null, false)
    expect(first).not.toBeNull()
    expect(appendDirectoryPage({ kind: 'directory', content: 'two\n', offset: 4, next_offset: 8,
      size_bytes: 8, total_entries: 3, eof: true }, first, false)).toBeNull()
    expect(appendDirectoryPage({ kind: 'directory', content: 'a\nb\n', offset: 0, next_offset: 4,
      size_bytes: 4, total_entries: 1, eof: true }, null, false)).toBeNull()
    expect(appendDirectoryPage({ kind: 'directory', content: '../\n', offset: 0, next_offset: 4,
      size_bytes: 4, total_entries: 1, eof: true }, null, false)).toBeNull()
    expect(appendDirectoryPage({ kind: 'directory', content: '', offset: 0, next_offset: 0,
      size_bytes: 4, total_entries: 1, eof: false }, null, false)).toBeNull()
  })
})
