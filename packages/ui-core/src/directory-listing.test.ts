import { describe, expect, it } from 'vitest'
import { appendDirectoryPage } from './directory-listing.js'

describe('directory pages', () => {
  it('joins split names across byte pages and keeps hidden and empty directories', () => {
    const first = appendDirectoryPage({ kind: 'directory', content: '.agents/\0long', offset: 0, next_offset: 13,
      size_bytes: 23, total_entries: 2, eof: false, directory_digest: 'a'.repeat(64) }, null, false, true)
    expect(first?.entries).toEqual([{ name: '.agents', directory: true }])
    const second = appendDirectoryPage({ kind: 'directory', content: '-name.txt\0', offset: 13, next_offset: 23,
      size_bytes: 23, total_entries: 2, eof: true, directory_digest: 'a'.repeat(64) }, first, false, true)
    expect(second?.entries).toEqual([{ name: '.agents', directory: true }, { name: 'long-name.txt', directory: false }])
    expect(second?.eof).toBe(true)
    expect(appendDirectoryPage({ kind: 'directory', content: '', offset: 0, next_offset: 0,
      size_bytes: 0, total_entries: 0, eof: true, directory_digest: 'a'.repeat(64) }, null, false, true)?.entries).toEqual([])
    expect(appendDirectoryPage({ kind: 'directory', content: 'a\nb\0', offset: 0, next_offset: 4,
      size_bytes: 4, total_entries: 1, eof: true, directory_digest: 'a'.repeat(64) }, null, false, true)?.entries)
      .toEqual([{ name: 'a\nb', directory: false }])
  })

  it('rejects changed, ambiguous, invalid or non-advancing pages', () => {
    const first = appendDirectoryPage({ kind: 'directory', content: 'one\0', offset: 0, next_offset: 4,
      size_bytes: 8, total_entries: 2, eof: false, directory_digest: 'a'.repeat(64) }, null, false, true)
    expect(first).not.toBeNull()
    expect(appendDirectoryPage({ kind: 'directory', content: 'two\0', offset: 4, next_offset: 8,
      size_bytes: 8, total_entries: 2, eof: true, directory_digest: 'b'.repeat(64) }, first, false, true)).toBeNull()
    expect(appendDirectoryPage({ kind: 'directory', content: 'a\nb\n', offset: 0, next_offset: 4,
      size_bytes: 4, total_entries: 1, eof: true }, null, false, false)).toBeNull()
    expect(appendDirectoryPage({ kind: 'directory', content: '../\0', offset: 0, next_offset: 4,
      size_bytes: 4, total_entries: 1, eof: true, directory_digest: 'a'.repeat(64) }, null, false, true)).toBeNull()
    expect(appendDirectoryPage({ kind: 'directory', content: '', offset: 0, next_offset: 0,
      size_bytes: 4, total_entries: 1, eof: false, directory_digest: 'a'.repeat(64) }, null, false, true)).toBeNull()
  })
})
